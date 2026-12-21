<?php

namespace App\Http\Controllers;

use App\Models\Task;
use App\Models\TaskDeadlineExtensionRequest;
use App\Models\User;
use App\Services\SupervisorTaskAccessService;
use App\Services\UserNotificationService;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Throwable;

class TaskDeadlineExtensionRequestController extends Controller
{
    public function __construct(
        private SupervisorTaskAccessService $taskAccess,
        private UserNotificationService $notifications
    ) {
    }

    public function store(Request $request, Task $task)
    {
        $request->validate([
            'reason' => 'required|string|max:1000',
            'proof' => 'required|file|image|mimes:jpg,jpeg,png,webp|mimetypes:image/jpeg,image/png,image/webp|max:10240',
            'error_reference_id' => 'nullable|string|max:32',
            'error_code' => 'nullable|string|max:64',
            'reported_server_time' => 'nullable|date',
            'reported_client_time' => 'nullable|date',
        ]);

        $user = Auth::user();
        if (
            !$user
            || !$user->active
            || !in_array($user->role_type, ['employee', 'crew'], true)
            || $task->task_context === 'manager_supervisor'
            || $task->employee_id !== $user->username
        ) {
            return response()->json(['message' => 'Tidak memiliki akses untuk mengajukan perpanjangan tenggat tugas ini.'], 403);
        }

        $proofFile = $request->file('proof');
        if (!$proofFile || !$proofFile->isValid() || !@getimagesize($proofFile->getRealPath())) {
            throw ValidationException::withMessages([
                'proof' => ['Bukti harus berupa gambar yang valid (JPG, PNG, atau WebP).'],
            ]);
        }

        $storedPath = null;

        try {
            $extensionRequest = DB::transaction(function () use ($request, $task, $user, $proofFile, &$storedPath) {
                $lockedTask = Task::with(['evidences', 'createdBy:username,is_back_office'])
                    ->lockForUpdate()
                    ->findOrFail($task->id);

                $today = Carbon::today();
                $now = Carbon::now();

                if (!Task::whereKey($lockedTask->id)->activeOnDate($today)->exists()) {
                    throw ValidationException::withMessages([
                        'task' => ['Perpanjangan tenggat hanya dapat diajukan untuk tugas hari ini.'],
                    ]);
                }

                if ($lockedTask->start_at && Carbon::parse($lockedTask->start_at)->gt($now)) {
                    throw ValidationException::withMessages([
                        'task' => ['Tugas belum memasuki jam mulai.'],
                    ]);
                }

                if ($lockedTask->status === 'approved') {
                    throw ValidationException::withMessages([
                        'task' => ['Tugas yang sudah disetujui tidak dapat diperpanjang tenggatnya.'],
                    ]);
                }

                $hasBlockingAfter = $lockedTask->evidences
                    ->where('type', 'after')
                    ->contains(fn ($evidence) => in_array($evidence->review_status, ['pending', 'approved'], true));

                if ($hasBlockingAfter) {
                    throw ValidationException::withMessages([
                        'task' => ['Tugas sudah memiliki bukti after yang menunggu pemeriksaan atau disetujui.'],
                    ]);
                }

                $maxAllowedDueAt = $this->maxAllowedDueAtFor($lockedTask, $today);
                if ($now->gte($maxAllowedDueAt)) {
                    throw ValidationException::withMessages([
                        'task' => ['Batas waktu pengajuan perpanjangan tenggat untuk hari ini sudah berakhir.'],
                    ]);
                }

                $existingRequests = TaskDeadlineExtensionRequest::where('task_id', $lockedTask->id)
                    ->lockForUpdate()
                    ->get();

                if ($existingRequests->contains('status', 'pending')) {
                    throw ValidationException::withMessages([
                        'request' => ['Pengajuan perpanjangan sebelumnya masih menunggu keputusan supervisor.'],
                    ]);
                }

                $attempts = $existingRequests->count();
                if ($attempts >= TaskDeadlineExtensionRequest::MAX_ATTEMPTS) {
                    throw ValidationException::withMessages([
                        'request' => ['Batas maksimal ' . TaskDeadlineExtensionRequest::MAX_ATTEMPTS . ' pengajuan perpanjangan untuk tugas ini sudah tercapai.'],
                    ]);
                }

                $storedPath = $proofFile->store('deadline-extension-proofs', 'local');

                return TaskDeadlineExtensionRequest::create([
                    'task_id' => $lockedTask->id,
                    'requester_id' => $user->username,
                    'attempt' => $attempts + 1,
                    'status' => 'pending',
                    'reason' => trim($request->reason),
                    'proof_file_path' => $storedPath,
                    'error_reference_id' => $request->filled('error_reference_id') ? trim($request->error_reference_id) : null,
                    'error_code' => $request->filled('error_code') ? trim($request->error_code) : null,
                    'reported_server_time' => $request->filled('reported_server_time') ? Carbon::parse($request->reported_server_time) : null,
                    'reported_client_time' => $request->filled('reported_client_time') ? Carbon::parse($request->reported_client_time) : null,
                    'original_due_at' => $lockedTask->due_at,
                ]);
            });
        } catch (QueryException $error) {
            if ($storedPath) {
                Storage::disk('local')->delete($storedPath);
            }
            if ((string) $error->getCode() === '23000' || (string) $error->getCode() === '23505') {
                return response()->json(['message' => 'Pengajuan serupa baru saja dibuat. Muat ulang halaman untuk melihat status terbaru.'], 409);
            }
            throw $error;
        } catch (Throwable $error) {
            if ($storedPath) {
                Storage::disk('local')->delete($storedPath);
            }
            throw $error;
        }

        $this->notifySupervisors($extensionRequest, $task, $user);

        $freshTask = Task::with([
            'evidences',
            'workStation',
            'assignmentBatch',
            'taskDefinition.taskArea',
            'deadlineExtensionRequests',
            'createdBy:username,is_back_office',
        ])->findOrFail($task->id);

        return response()->json([
            'message' => 'Permintaan perpanjangan tenggat berhasil dikirim.',
            'request' => $this->serialize($extensionRequest->load(['task.evidences', 'requester:username,name', 'reviewer:username,name'])),
            'task' => $freshTask,
            'server_time' => Carbon::now()->toIso8601String(),
        ], 201);
    }

    public function index(Request $request)
    {
        $request->validate([
            'tab' => ['nullable', Rule::in(['pending', 'history'])],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:1,20'],
        ]);

        $supervisor = Auth::user();
        if (!$supervisor || !$supervisor->active || $supervisor->role_type !== 'supervisor') {
            return response()->json(['message' => 'Tidak memiliki akses.'], 403);
        }

        $today = Carbon::today();
        $permanentCrewIds = $supervisor->subordinateLines()
            ->where('status', 'active')
            ->where('relation_type', 'permanent')
            ->pluck('subordinate_id');

        $backupCrewIds = DB::table('supervisor_backup_assignments as sba')
            ->join('supervisor_backup_requests as sbr', 'sbr.id', '=', 'sba.backup_request_id')
            ->where('sbr.backup_supervisor_id', $supervisor->username)
            ->where('sbr.status', 'approved')
            ->whereDate('sbr.start_date', '<=', $today->toDateString())
            ->whereDate('sbr.end_date', '>=', $today->toDateString())
            ->pluck('sba.subordinate_id');

        $backupPairs = $this->taskAccess->reviewableBackupPairs($supervisor, $backupCrewIds, $today);

        $scopedQuery = TaskDeadlineExtensionRequest::query()
            ->whereHas('task', function ($taskQuery) use ($supervisor, $backupPairs, $permanentCrewIds) {
                $taskQuery->where(function ($ctx) {
                    $ctx->whereNull('task_context')->orWhere('task_context', '!=', 'manager_supervisor');
                });
                $this->taskAccess->constrainReviewableTasks($taskQuery, $supervisor, $backupPairs, $permanentCrewIds);
            });

        $pendingCount = (clone $scopedQuery)->where('status', 'pending')->count();

        $tab = $request->input('tab', 'pending');
        if ($tab === 'history') {
            $scopedQuery->whereIn('status', ['approved', 'rejected']);
        } else {
            $scopedQuery->where('status', 'pending');
        }

        if ($request->filled('search')) {
            $search = trim($request->input('search'));
            $like = DB::getDriverName() === 'pgsql' ? 'ilike' : 'like';
            $scopedQuery->where(function ($query) use ($search, $like) {
                $query->where('requester_id', $like, "%{$search}%")
                    ->orWhere('error_reference_id', $like, "%{$search}%")
                    ->orWhereHas('requester', fn ($u) => $u->where('name', $like, "%{$search}%"))
                    ->orWhereHas('task', fn ($t) => $t->where('title', $like, "%{$search}%"));
            });
        }

        $perPage = (int) $request->input('per_page', 8);
        $paginator = $scopedQuery
            ->with(['task.evidences', 'requester:username,name', 'reviewer:username,name'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        return response()->json([
            'requests' => collect($paginator->items())->map(fn (TaskDeadlineExtensionRequest $item) => $this->serialize($item))->values(),
            'pending_count' => $pendingCount,
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'server_time' => Carbon::now()->toIso8601String(),
        ]);
    }

    public function proof(TaskDeadlineExtensionRequest $deadlineExtensionRequest)
    {
        $user = Auth::user();
        $task = $deadlineExtensionRequest->task;

        $isRequester = $user && $user->active && $user->username === $deadlineExtensionRequest->requester_id;
        $isReviewer = $user
            && $user->active
            && $user->role_type === 'supervisor'
            && $task
            && $this->taskAccess->canReviewTask($user, $task, Carbon::today());

        if (!$isRequester && !$isReviewer) {
            return response()->json(['message' => 'Tidak memiliki akses untuk melihat bukti ini.'], 403);
        }

        if (!$deadlineExtensionRequest->proof_file_path || !Storage::disk('local')->exists($deadlineExtensionRequest->proof_file_path)) {
            return response()->json(['message' => 'File bukti tidak ditemukan.'], 404);
        }

        return Storage::disk('local')->response(
            $deadlineExtensionRequest->proof_file_path,
            null,
            [
                'X-Content-Type-Options' => 'nosniff',
                'Cache-Control' => 'private, max-age=300',
            ]
        );
    }

    public function review(Request $request, TaskDeadlineExtensionRequest $deadlineExtensionRequest)
    {
        $request->validate([
            'decision' => ['required', Rule::in(['approved', 'rejected'])],
            'extension_minutes' => [
                'required_if:decision,approved',
                'nullable',
                'integer',
                'min:' . TaskDeadlineExtensionRequest::MIN_EXTENSION_MINUTES,
                'max:' . TaskDeadlineExtensionRequest::MAX_EXTENSION_MINUTES,
            ],
            'rejection_reason' => 'required_if:decision,rejected|nullable|string|max:1000',
        ]);

        $supervisor = Auth::user();
        $task = $deadlineExtensionRequest->task;
        if (
            !$supervisor
            || !$supervisor->active
            || $supervisor->role_type !== 'supervisor'
            || !$task
            || $task->task_context === 'manager_supervisor'
            || !$this->taskAccess->canReviewTask($supervisor, $task, Carbon::today())
        ) {
            return response()->json(['message' => 'Tidak memiliki akses untuk meninjau permintaan ini.'], 403);
        }

        $updated = DB::transaction(function () use ($request, $supervisor, $deadlineExtensionRequest) {
            $lockedRequest = TaskDeadlineExtensionRequest::lockForUpdate()->findOrFail($deadlineExtensionRequest->id);
            if ($lockedRequest->status !== 'pending') {
                throw ValidationException::withMessages([
                    'decision' => ['Permintaan ini sudah pernah diproses.'],
                ]);
            }

            $lockedTask = Task::with(['evidences', 'createdBy:username,is_back_office'])
                ->lockForUpdate()
                ->findOrFail($lockedRequest->task_id);

            $today = Carbon::today();
            $now = Carbon::now();

            if (!$this->taskAccess->canReviewTask($supervisor, $lockedTask, $today)) {
                abort(403, 'Tidak memiliki akses untuk meninjau permintaan ini.');
            }

            if ($request->input('decision') === 'rejected') {
                $lockedRequest->update([
                    'status' => 'rejected',
                    'rejection_reason' => trim((string) $request->input('rejection_reason')),
                    'reviewed_by' => $supervisor->username,
                    'reviewed_at' => $now,
                ]);

                return $lockedRequest->load(['task.evidences', 'requester:username,name', 'reviewer:username,name']);
            }

            if (!Task::whereKey($lockedTask->id)->activeOnDate($today)->exists()) {
                throw ValidationException::withMessages([
                    'decision' => ['Perpanjangan tenggat hanya dapat disetujui untuk tugas hari ini.'],
                ]);
            }

            if ($lockedTask->status === 'approved') {
                throw ValidationException::withMessages([
                    'decision' => ['Tugas sudah disetujui sehingga tenggat tidak dapat diperpanjang.'],
                ]);
            }

            $hasBlockingAfter = $lockedTask->evidences
                ->where('type', 'after')
                ->contains(fn ($evidence) => in_array($evidence->review_status, ['pending', 'approved'], true));

            if ($hasBlockingAfter) {
                throw ValidationException::withMessages([
                    'decision' => ['Tugas sudah memiliki bukti after yang menunggu pemeriksaan atau disetujui.'],
                ]);
            }

            $maxAllowedDueAt = $this->maxAllowedDueAtFor($lockedTask, $today);
            if ($now->gte($maxAllowedDueAt)) {
                throw ValidationException::withMessages([
                    'decision' => ['Batas waktu perpanjangan untuk hari ini sudah berakhir.'],
                ]);
            }

            $extensionMinutes = (int) $request->input('extension_minutes');
            $currentDueAt = Carbon::parse($lockedTask->due_at);
            $baseTime = $now->gt($currentDueAt) ? $now : $currentDueAt;
            $newDueAt = $baseTime->copy()->addMinutes($extensionMinutes);
            if ($newDueAt->gt($maxAllowedDueAt)) {
                $newDueAt = $maxAllowedDueAt->copy();
            }

            $lockedTask->due_at = $newDueAt;
            $lockedTask->save();

            $lockedRequest->update([
                'status' => 'approved',
                'approved_extension_minutes' => $extensionMinutes,
                'approved_due_at' => $newDueAt,
                'rejection_reason' => null,
                'reviewed_by' => $supervisor->username,
                'reviewed_at' => $now,
            ]);

            return $lockedRequest->load(['task.evidences', 'requester:username,name', 'reviewer:username,name']);
        });

        $taskTitle = $updated->task?->title ?? 'Tugas';
        if ($updated->status === 'approved') {
            $newDueLabel = $updated->approved_due_at?->copy()->timezone('Asia/Jakarta')->format('H:i') . ' WIB';
            $this->notifications->createAndPush(
                $updated->requester_id,
                'task_deadline_extension_approved',
                'Perpanjangan Tenggat Disetujui',
                'Tenggat tugas "' . $taskTitle . '" diperpanjang hingga pukul ' . $newDueLabel . '.',
                'Silakan segera unggah bukti pekerjaan sebelum tenggat berakhir.',
                [
                    'task_id' => $updated->task_id,
                    'request_id' => $updated->id,
                    'url' => '/',
                    'tag' => 'task-deadline-ext-' . $updated->id,
                ]
            );
        } else {
            $this->notifications->createAndPush(
                $updated->requester_id,
                'task_deadline_extension_rejected',
                'Perpanjangan Tenggat Ditolak',
                'Pengajuan perpanjangan tenggat tugas "' . $taskTitle . '" ditolak.',
                $updated->rejection_reason,
                [
                    'task_id' => $updated->task_id,
                    'request_id' => $updated->id,
                    'url' => '/',
                    'tag' => 'task-deadline-ext-' . $updated->id,
                ]
            );
        }

        return response()->json([
            'message' => $updated->status === 'approved'
                ? 'Perpanjangan tenggat disetujui.'
                : 'Pengajuan perpanjangan tenggat ditolak.',
            'request' => $this->serialize($updated),
            'server_time' => Carbon::now()->toIso8601String(),
        ]);
    }

    private function notifySupervisors(TaskDeadlineExtensionRequest $extensionRequest, Task $task, User $requester): void
    {
        $today = Carbon::today()->toDateString();

        $permanentLeaders = DB::table('reporting_lines')
            ->where('subordinate_id', $task->employee_id)
            ->where('status', 'active')
            ->where('relation_type', 'permanent')
            ->pluck('leader_id');

        $backupSupervisors = DB::table('supervisor_backup_assignments as sba')
            ->join('supervisor_backup_requests as sbr', 'sbr.id', '=', 'sba.backup_request_id')
            ->where('sba.subordinate_id', $task->employee_id)
            ->where('sbr.requester_id', $task->employer_id)
            ->where('sbr.status', 'approved')
            ->whereDate('sbr.start_date', '<=', $today)
            ->whereDate('sbr.end_date', '>=', $today)
            ->pluck('sbr.backup_supervisor_id');

        collect([$task->employer_id])
            ->merge($permanentLeaders)
            ->merge($backupSupervisors)
            ->filter()
            ->unique()
            ->each(function (string $supervisorId) use ($extensionRequest, $task, $requester) {
                $this->notifications->createAndPush(
                    $supervisorId,
                    'task_deadline_extension_requested',
                    'Permintaan Perpanjang Tenggat',
                    $requester->name . ' mengajukan perpanjangan tenggat untuk "' . $task->title . '".',
                    $extensionRequest->reason,
                    [
                        'task_id' => $task->id,
                        'request_id' => $extensionRequest->id,
                        'url' => '/',
                        'tag' => 'task-deadline-ext-' . $extensionRequest->id,
                    ]
                );
            });
    }

    private function maxAllowedDueAtFor(Task $task, Carbon $today): Carbon
    {
        $isBackOffice = (bool) ($task->createdBy?->is_back_office ?? false);
        if ($isBackOffice) {
            return $today->copy()->endOfDay();
        }

        $latestTime = (string) config('task_review.normal_latest_due_time', '22:59:59');
        return Carbon::parse($today->toDateString() . ' ' . $latestTime);
    }

    private function serialize(TaskDeadlineExtensionRequest $item): array
    {
        $task = $item->task;
        $hasBefore = $task && $task->relationLoaded('evidences')
            ? $task->evidences->contains('type', 'before')
            : false;

        return [
            'id' => $item->id,
            'task_id' => $item->task_id,
            'attempt' => (int) $item->attempt,
            'status' => $item->status,
            'reason' => $item->reason,
            'proof_url' => '/api/deadline-extension-requests/' . $item->id . '/proof',
            'error_reference_id' => $item->error_reference_id,
            'error_code' => $item->error_code,
            'reported_server_time' => $item->reported_server_time?->toIso8601String(),
            'reported_client_time' => $item->reported_client_time?->toIso8601String(),
            'original_due_at' => $item->original_due_at?->toIso8601String(),
            'approved_extension_minutes' => $item->approved_extension_minutes ? (int) $item->approved_extension_minutes : null,
            'approved_due_at' => $item->approved_due_at?->toIso8601String(),
            'rejection_reason' => $item->rejection_reason,
            'reviewed_at' => $item->reviewed_at?->toIso8601String(),
            'created_at' => $item->created_at?->toIso8601String(),
            'task' => $task ? [
                'id' => $task->id,
                'title' => $task->title,
                'status' => $task->status,
                'due_at' => $task->due_at ? Carbon::parse($task->due_at)->toIso8601String() : null,
                'has_before_evidence' => $hasBefore,
            ] : null,
            'requester' => $item->requester ? [
                'id' => $item->requester->username,
                'name' => $item->requester->name,
            ] : ['id' => $item->requester_id, 'name' => $item->requester_id],
            'reviewer' => $item->reviewer ? [
                'id' => $item->reviewer->username,
                'name' => $item->reviewer->name,
            ] : null,
        ];
    }
}

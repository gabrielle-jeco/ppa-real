<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Models\TaskDeadlineExtensionRequest;
use App\Models\TaskEvidence;
use App\Models\User;
use App\Services\UserNotificationService;
use Carbon\Carbon;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Mockery;
use Tests\TestCase;

class TaskDeadlineExtensionRequestTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
        ]);
        DB::purge('sqlite');
        DB::reconnect('sqlite');
        Storage::fake('local');
        Storage::fake('public');

        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('username')->unique();
            $table->string('password');
            $table->boolean('active')->default(true);
            $table->boolean('is_back_office')->default(false);
            $table->timestamps();
        });
        Schema::create('user_locations', function (Blueprint $table) {
            $table->id();
            $table->string('user_id');
            $table->string('location_id')->nullable();
            $table->string('job_level')->nullable();
            $table->timestamps();
        });
        Schema::create('reporting_lines', function (Blueprint $table) {
            $table->id();
            $table->string('leader_id');
            $table->string('subordinate_id');
            $table->string('status')->default('active');
            $table->string('relation_type')->default('permanent');
            $table->date('effective_from')->nullable();
            $table->date('effective_until')->nullable();
            $table->unsignedBigInteger('backup_request_id')->nullable();
            $table->timestamps();
        });
        Schema::create('supervisor_backup_requests', function (Blueprint $table) {
            $table->id();
            $table->string('requester_id');
            $table->string('backup_supervisor_id');
            $table->date('start_date');
            $table->date('end_date');
            $table->string('status')->default('pending');
            $table->timestamps();
        });
        Schema::create('supervisor_backup_assignments', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('backup_request_id');
            $table->string('subordinate_id');
            $table->timestamps();
        });
        Schema::create('work_stations', function (Blueprint $table) {
            $table->id();
            $table->string('name')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
        Schema::create('task_areas', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('work_station_id')->nullable();
            $table->string('name')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
        Schema::create('task_definitions', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_area_id')->nullable();
            $table->string('title')->nullable();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
        Schema::create('task_assignment_batches', function (Blueprint $table) {
            $table->id();
            $table->timestamps();
        });
        Schema::create('guide_reads', function (Blueprint $table) {
            $table->id();
            $table->string('user_id');
            $table->unsignedBigInteger('work_station_id');
            $table->date('read_date');
            $table->timestamps();
        });
        Schema::create('tasks', function (Blueprint $table) {
            $table->id();
            $table->string('employee_id');
            $table->string('employer_id');
            $table->unsignedBigInteger('work_station_id')->nullable();
            $table->unsignedBigInteger('task_definition_id')->nullable();
            $table->unsignedBigInteger('assignment_batch_id')->nullable();
            $table->string('assignment_type')->nullable();
            $table->string('task_context')->nullable()->default('crew');
            $table->string('title')->nullable();
            $table->text('description')->nullable();
            $table->dateTime('start_at')->nullable();
            $table->dateTime('due_at');
            $table->dateTime('approval_deadline_at')->nullable();
            $table->dateTime('revision_deadline_at')->nullable();
            $table->string('status')->default('pending');
            $table->timestamps();
        });
        Schema::create('task_evidences', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_id');
            $table->string('file_path');
            $table->string('type');
            $table->unsignedTinyInteger('attempt_no')->nullable();
            $table->string('review_status')->nullable();
            $table->text('rejection_reason')->nullable();
            $table->string('reviewed_by')->nullable();
            $table->dateTime('reviewed_at')->nullable();
            $table->decimal('awarded_score', 5, 2)->nullable();
            $table->timestamps();
        });
        Schema::create('task_deadline_extension_requests', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('task_id');
            $table->string('requester_id');
            $table->unsignedTinyInteger('attempt');
            $table->string('status', 20)->default('pending');
            $table->text('reason');
            $table->string('proof_file_path');
            $table->string('error_reference_id', 32)->nullable();
            $table->string('error_code', 64)->nullable();
            $table->dateTime('reported_server_time')->nullable();
            $table->dateTime('reported_client_time')->nullable();
            $table->dateTime('original_due_at');
            $table->unsignedTinyInteger('approved_extension_minutes')->nullable();
            $table->dateTime('approved_due_at')->nullable();
            $table->string('reviewed_by')->nullable();
            $table->text('rejection_reason')->nullable();
            $table->dateTime('reviewed_at')->nullable();
            $table->timestamps();
            $table->unique(['task_id', 'attempt'], 'tder_task_attempt_unique');
        });

        Carbon::setTestNow(Carbon::parse('2026-12-21 13:05:00', 'Asia/Jakarta'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        DB::disconnect('sqlite');
        parent::tearDown();
    }

    private function seedScenario(array $taskOverrides = []): array
    {
        $supervisor = $this->createUser('spv-1', 'Supervisor Satu', 'supervisor');
        $crew = $this->createUser('crew-1', 'Crew Satu', 'sc');

        DB::table('reporting_lines')->insert([
            'leader_id' => $supervisor->username,
            'subordinate_id' => $crew->username,
            'status' => 'active',
            'relation_type' => 'permanent',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('work_stations')->insert([
            'id' => 1,
            'name' => 'cashier',
            'active' => true,
        ]);

        DB::table('guide_reads')->insert([
            'user_id' => $crew->username,
            'work_station_id' => 1,
            'read_date' => Carbon::today()->toDateString(),
        ]);

        $task = Task::create(array_merge([
            'employee_id' => $crew->username,
            'employer_id' => $supervisor->username,
            'work_station_id' => 1,
            'title' => 'Cek Area Kasir',
            'start_at' => Carbon::parse('2026-12-21 08:00:00', 'Asia/Jakarta'),
            'due_at' => Carbon::parse('2026-12-21 13:00:00', 'Asia/Jakarta'),
            'approval_deadline_at' => Carbon::parse('2026-12-21 23:59:59', 'Asia/Jakarta'),
            'revision_deadline_at' => Carbon::parse('2026-12-21 23:29:59', 'Asia/Jakarta'),
            'status' => 'pending',
        ], $taskOverrides));

        return [$supervisor, $crew, $task];
    }

    private function createUser(string $username, string $name, string $jobLevel, bool $isBackOffice = false): User
    {
        $user = new User();
        $user->username = $username;
        $user->name = $name;
        $user->password = 'secret';
        $user->active = true;
        $user->is_back_office = $isBackOffice;
        $user->save();

        DB::table('user_locations')->insert([
            'user_id' => $username,
            'location_id' => 'YTH',
            'job_level' => $jobLevel,
        ]);

        return $user;
    }

    private function mockNotifications(?array &$calls = null): \Mockery\MockInterface
    {
        $mock = Mockery::mock(UserNotificationService::class);
        $mock->shouldReceive('createAndPush')->zeroOrMoreTimes()->andReturnUsing(function (...$args) use (&$calls) {
            if (is_array($calls)) {
                $calls[] = $args;
            }
            return null;
        });
        $mock->shouldReceive('createOrRefreshAggregateAndPush')->zeroOrMoreTimes()->andReturnNull();
        $mock->shouldReceive('refreshAggregate')->zeroOrMoreTimes()->andReturnNull();
        $this->app->instance(UserNotificationService::class, $mock);

        return $mock;
    }

    public function test_crew_can_submit_request_after_due_with_or_without_before_evidence(): void
    {
        [$supervisor, $crew, $task] = $this->seedScenario();
        $calls = [];
        $this->mockNotifications($calls);

        $response = $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Jam HP masih 12.55 tapi server sudah 13.05.',
                'proof' => UploadedFile::fake()->image('proof.png', 400, 800),
                'error_reference_id' => 'OIYVBHVY49',
                'error_code' => 'EVIDENCE_UPLOAD_REJECTED',
                'reported_server_time' => '2026-12-21T13:05:00+07:00',
                'reported_client_time' => '2026-12-21T12:55:00+07:00',
            ]);

        $response->assertCreated()
            ->assertJsonPath('request.status', 'pending')
            ->assertJsonPath('request.attempt', 1)
            ->assertJsonPath('request.error_reference_id', 'OIYVBHVY49')
            ->assertJsonPath('task.deadline_extension_summary.can_request', false)
            ->assertJsonPath('task.deadline_extension_summary.attempts_used', 1);

        $record = TaskDeadlineExtensionRequest::firstOrFail();
        Storage::disk('local')->assertExists($record->proof_file_path);
        $this->assertCount(1, $calls);
        $this->assertSame($supervisor->username, $calls[0][0]);
        $this->assertSame('task_deadline_extension_requested', $calls[0][1]);

        // Also test a second task that already has a 'before' photo
        $taskWithBefore = Task::create([
            'employee_id' => $crew->username,
            'employer_id' => $supervisor->username,
            'work_station_id' => 1,
            'title' => 'Tutup Kasir',
            'start_at' => Carbon::parse('2026-12-21 08:00:00', 'Asia/Jakarta'),
            'due_at' => Carbon::parse('2026-12-21 13:00:00', 'Asia/Jakarta'),
            'approval_deadline_at' => Carbon::parse('2026-12-21 23:59:59', 'Asia/Jakarta'),
            'revision_deadline_at' => Carbon::parse('2026-12-21 23:29:59', 'Asia/Jakarta'),
            'status' => 'pending',
        ]);
        TaskEvidence::create([
            'task_id' => $taskWithBefore->id,
            'file_path' => 'tasks/before.jpg',
            'type' => 'before',
        ]);

        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $taskWithBefore->id . '/deadline-extension-requests', [
                'reason' => 'Sudah upload before, gagal upload after karena drift.',
                'proof' => UploadedFile::fake()->image('proof2.jpg', 400, 800),
            ])
            ->assertCreated()
            ->assertJsonPath('request.task.has_before_evidence', true);
    }

    public function test_submission_validations_and_guards(): void
    {
        [$supervisor, $crew, $task] = $this->seedScenario();
        $otherCrew = $this->createUser('crew-2', 'Crew Dua', 'sc');
        $this->mockNotifications();

        // Missing proof
        $this->actingAs($crew, 'sanctum')
            ->postJson('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Drift',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('proof');

        // Wrong crew
        $this->actingAs($otherCrew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Bukan tugas saya',
                'proof' => UploadedFile::fake()->image('proof.png'),
            ])
            ->assertForbidden();

        // Approved task
        $approvedTask = Task::create([
            'employee_id' => $crew->username,
            'employer_id' => $supervisor->username,
            'title' => 'Approved Task',
            'start_at' => Carbon::parse('2026-12-21 08:00:00', 'Asia/Jakarta'),
            'due_at' => Carbon::parse('2026-12-21 13:00:00', 'Asia/Jakarta'),
            'status' => 'approved',
        ]);
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $approvedTask->id . '/deadline-extension-requests', [
                'reason' => 'Sudah approved',
                'proof' => UploadedFile::fake()->image('proof.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();

        // Task with pending after evidence
        $afterPendingTask = Task::create([
            'employee_id' => $crew->username,
            'employer_id' => $supervisor->username,
            'title' => 'After Pending',
            'start_at' => Carbon::parse('2026-12-21 08:00:00', 'Asia/Jakarta'),
            'due_at' => Carbon::parse('2026-12-21 13:00:00', 'Asia/Jakarta'),
            'status' => 'pending',
        ]);
        TaskEvidence::create([
            'task_id' => $afterPendingTask->id,
            'file_path' => 'tasks/after.jpg',
            'type' => 'after',
            'attempt_no' => 1,
            'review_status' => 'pending',
        ]);
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $afterPendingTask->id . '/deadline-extension-requests', [
                'reason' => 'Sudah ada after pending',
                'proof' => UploadedFile::fake()->image('proof.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();

        // Historical task
        $yesterdayTask = Task::create([
            'employee_id' => $crew->username,
            'employer_id' => $supervisor->username,
            'title' => 'Yesterday Task',
            'start_at' => Carbon::parse('2026-12-20 08:00:00', 'Asia/Jakarta'),
            'due_at' => Carbon::parse('2026-12-20 13:00:00', 'Asia/Jakarta'),
            'status' => 'pending',
        ]);
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $yesterdayTask->id . '/deadline-extension-requests', [
                'reason' => 'Tugas kemarin',
                'proof' => UploadedFile::fake()->image('proof.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();

        // Duplicate pending
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Pengajuan 1',
                'proof' => UploadedFile::fake()->image('proof1.png'),
            ])
            ->assertCreated();

        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Pengajuan duplikat',
                'proof' => UploadedFile::fake()->image('proof-dup.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();

        // Max 3 attempts total
        TaskDeadlineExtensionRequest::where('task_id', $task->id)->update(['status' => 'rejected']);
        for ($i = 2; $i <= 3; $i++) {
            $this->actingAs($crew, 'sanctum')
                ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                    'reason' => 'Pengajuan ' . $i,
                    'proof' => UploadedFile::fake()->image('proof-' . $i . '.png'),
                ])
                ->assertCreated();
            TaskDeadlineExtensionRequest::where('task_id', $task->id)->update(['status' => 'rejected']);
        }

        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Pengajuan 4',
                'proof' => UploadedFile::fake()->image('proof-4.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();
    }

    public function test_approval_math_with_server_drift_and_allows_after_upload(): void
    {
        [$supervisor, $crew, $task] = $this->seedScenario();
        TaskEvidence::create([
            'task_id' => $task->id,
            'file_path' => 'tasks/before.jpg',
            'type' => 'before',
        ]);
        $this->mockNotifications();

        $created = $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Drift 15 menit saat upload after',
                'proof' => UploadedFile::fake()->image('drift.png'),
            ])
            ->assertCreated()
            ->json('request');

        // Validation bounds: 4 and 16 rejected
        $this->actingAs($supervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'approved',
                'extension_minutes' => 4,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('extension_minutes');

        $this->actingAs($supervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'approved',
                'extension_minutes' => 16,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('extension_minutes');

        // Server now = 13:05, due_at = 13:00 -> +10m => 13:15
        $this->actingAs($supervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'approved',
                'extension_minutes' => 10,
            ])
            ->assertOk()
            ->assertJsonPath('request.status', 'approved')
            ->assertJsonPath('request.approved_extension_minutes', 10);

        $task->refresh();
        $this->assertSame('2026-12-21 13:15:00', Carbon::parse($task->due_at)->format('Y-m-d H:i:s'));
        $this->assertSame(1, $task->evidences()->where('type', 'before')->count());

        // Crew can now upload after evidence at server time 13:10
        Carbon::setTestNow(Carbon::parse('2026-12-21 13:10:00', 'Asia/Jakarta'));
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/evidence', [
                'after' => [UploadedFile::fake()->image('after.jpg', 400, 400)],
            ])
            ->assertOk()
            ->assertJsonPath('review_summary.current_attempt', 1)
            ->assertJsonPath('review_summary.latest_after_status', 'pending');
    }

    public function test_approval_math_when_server_before_due_at_extends_from_existing_due(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-21 12:58:00', 'Asia/Jakarta'));
        [$supervisor, $crew, $task] = $this->seedScenario();
        $this->mockNotifications();

        $created = $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Antisipasi server drift',
                'proof' => UploadedFile::fake()->image('drift.png'),
            ])
            ->assertCreated()
            ->json('request');

        $this->actingAs($supervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'approved',
                'extension_minutes' => 5,
            ])
            ->assertOk()
            ->assertJsonPath('request.approved_extension_minutes', 5);

        $task->refresh();
        $this->assertSame('2026-12-21 13:05:00', Carbon::parse($task->due_at)->format('Y-m-d H:i:s'));
    }

    public function test_non_back_office_clamp_and_after_cutoff_rejection(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-21 22:55:00', 'Asia/Jakarta'));
        [$supervisor, $crew, $task] = $this->seedScenario([
            'due_at' => Carbon::parse('2026-12-21 22:50:00', 'Asia/Jakarta'),
        ]);
        $this->mockNotifications();

        $created = $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Drift malam hari',
                'proof' => UploadedFile::fake()->image('drift.png'),
            ])
            ->assertCreated()
            ->json('request');

        $this->actingAs($supervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'approved',
                'extension_minutes' => 15,
            ])
            ->assertOk();

        $task->refresh();
        $this->assertSame('2026-12-21 22:59:59', Carbon::parse($task->due_at)->format('Y-m-d H:i:s'));

        // After 22:59:59 submission is rejected for non-back-office
        Carbon::setTestNow(Carbon::parse('2026-12-21 23:05:00', 'Asia/Jakarta'));
        $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Sudah lewat batas harian',
                'proof' => UploadedFile::fake()->image('drift2.png'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable();
    }

    public function test_rejection_requires_reason_and_backup_supervisor_can_review_and_view_proof(): void
    {
        [$supervisor, $crew, $task] = $this->seedScenario();
        $backupSupervisor = $this->createUser('spv-backup', 'Supervisor Backup', 'supervisor');
        $unrelatedSupervisor = $this->createUser('spv-other', 'Supervisor Lain', 'supervisor');

        $backupReqId = DB::table('supervisor_backup_requests')->insertGetId([
            'requester_id' => $supervisor->username,
            'backup_supervisor_id' => $backupSupervisor->username,
            'start_date' => '2026-12-21',
            'end_date' => '2026-12-21',
            'status' => 'approved',
        ]);
        DB::table('supervisor_backup_assignments')->insert([
            'backup_request_id' => $backupReqId,
            'subordinate_id' => $crew->username,
        ]);

        $calls = [];
        $this->mockNotifications($calls);

        $created = $this->actingAs($crew, 'sanctum')
            ->post('/api/tasks/' . $task->id . '/deadline-extension-requests', [
                'reason' => 'Drift lagi',
                'proof' => UploadedFile::fake()->image('proof.png'),
            ])
            ->assertCreated()
            ->json('request');

        // Unrelated supervisor cannot list/view/review
        $this->actingAs($unrelatedSupervisor, 'sanctum')
            ->getJson('/api/supervisor/deadline-extension-requests')
            ->assertOk()
            ->assertJsonPath('pending_count', 0);

        $this->actingAs($unrelatedSupervisor, 'sanctum')
            ->get('/api/deadline-extension-requests/' . $created['id'] . '/proof')
            ->assertForbidden();

        $this->actingAs($unrelatedSupervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'rejected',
                'rejection_reason' => 'Bukan wewenang',
            ])
            ->assertForbidden();

        // Active backup supervisor can list and view proof
        $this->actingAs($backupSupervisor, 'sanctum')
            ->getJson('/api/supervisor/deadline-extension-requests?tab=pending')
            ->assertOk()
            ->assertJsonPath('pending_count', 1)
            ->assertJsonPath('requests.0.id', $created['id']);

        $proofResponse = $this->actingAs($backupSupervisor, 'sanctum')
            ->get('/api/deadline-extension-requests/' . $created['id'] . '/proof');
        $proofResponse->assertOk();
        $this->assertSame('nosniff', $proofResponse->headers->get('X-Content-Type-Options'));

        // Rejection requires reason
        $this->actingAs($backupSupervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'rejected',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('rejection_reason');

        // Valid rejection
        $this->actingAs($backupSupervisor, 'sanctum')
            ->patchJson('/api/supervisor/deadline-extension-requests/' . $created['id'] . '/review', [
                'decision' => 'rejected',
                'rejection_reason' => 'Jam HP pada screenshot juga sudah melewati tenggat.',
            ])
            ->assertOk()
            ->assertJsonPath('request.status', 'rejected')
            ->assertJsonPath('request.reviewer.id', $backupSupervisor->username);

        $rejectedNotif = collect($calls)->first(fn ($args) => $args[0] === $crew->username && $args[1] === 'task_deadline_extension_rejected');
        $this->assertNotNull($rejectedNotif);
    }
}

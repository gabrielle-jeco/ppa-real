<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class TaskDeadlineExtensionRequest extends Model
{
    use HasFactory;

    public const MAX_ATTEMPTS = 3;
    public const MIN_EXTENSION_MINUTES = 5;
    public const MAX_EXTENSION_MINUTES = 15;

    protected $fillable = [
        'task_id',
        'requester_id',
        'attempt',
        'status',
        'reason',
        'proof_file_path',
        'error_reference_id',
        'error_code',
        'reported_server_time',
        'reported_client_time',
        'original_due_at',
        'approved_extension_minutes',
        'approved_due_at',
        'reviewed_by',
        'rejection_reason',
        'reviewed_at',
    ];

    protected $casts = [
        'reported_server_time' => 'datetime',
        'reported_client_time' => 'datetime',
        'original_due_at' => 'datetime',
        'approved_due_at' => 'datetime',
        'reviewed_at' => 'datetime',
    ];

    public function task()
    {
        return $this->belongsTo(Task::class);
    }

    public function requester()
    {
        return $this->belongsTo(User::class, 'requester_id', 'username');
    }

    public function reviewer()
    {
        return $this->belongsTo(User::class, 'reviewed_by', 'username');
    }
}

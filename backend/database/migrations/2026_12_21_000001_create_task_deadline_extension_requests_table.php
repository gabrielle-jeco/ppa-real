<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('task_deadline_extension_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('task_id')->constrained('tasks')->cascadeOnDelete();
            $table->string('requester_id');
            $table->unsignedTinyInteger('attempt');
            $table->string('status', 20)->default('pending');
            $table->text('reason');
            $table->string('proof_file_path');
            $table->string('error_reference_id', 32)->nullable();
            $table->string('error_code', 64)->nullable();
            $table->timestamp('reported_server_time')->nullable();
            $table->timestamp('reported_client_time')->nullable();
            $table->timestamp('original_due_at');
            $table->unsignedTinyInteger('approved_extension_minutes')->nullable();
            $table->timestamp('approved_due_at')->nullable();
            $table->string('reviewed_by')->nullable();
            $table->text('rejection_reason')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->foreign('requester_id')->references('username')->on('users')->restrictOnDelete();
            $table->foreign('reviewed_by')->references('username')->on('users')->nullOnDelete();

            $table->unique(['task_id', 'attempt'], 'tder_task_attempt_unique');
            $table->index(['task_id', 'status'], 'tder_task_status_idx');
            $table->index(['requester_id', 'status'], 'tder_requester_status_idx');
            $table->index(['status', 'created_at'], 'tder_status_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_deadline_extension_requests');
    }
};

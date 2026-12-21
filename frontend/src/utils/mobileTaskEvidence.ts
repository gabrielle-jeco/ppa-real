interface EvidenceAccessTask {
    start_at?: string | null;
    due_at: string;
    status: string;
    _selected_date?: string;
    evidences?: { type: string; review_status?: string | null }[];
    review_summary?: {
        can_upload_before?: boolean;
        can_upload_after: boolean;
    };
    deadline_extension_summary?: DeadlineExtensionSummary | null;
}

export interface DeadlineExtensionRequestSummary {
    id: number;
    attempt: number;
    status: 'pending' | 'approved' | 'rejected' | string;
    reason?: string | null;
    rejection_reason?: string | null;
    approved_extension_minutes?: number | null;
    approved_due_at?: string | null;
    original_due_at?: string | null;
    error_reference_id?: string | null;
    created_at?: string | null;
    reviewed_at?: string | null;
}

export interface DeadlineExtensionSummary {
    can_request: boolean;
    attempts_used: number;
    max_attempts: number;
    min_extension_minutes?: number;
    max_extension_minutes?: number;
    latest_request?: DeadlineExtensionRequestSummary | null;
}

// Same policy for crew and supervisor. The server owns revision-window permissions.
export function getMobileEvidenceAccess(task: EvidenceAccessTask, { resultOnly = false, readOnly = false, now = new Date() } = {}) {
    const isPastDue = new Date(task.due_at) < now;
    const isBeforeStart = Boolean(task.start_at && new Date(task.start_at) > now);
    const isNonTodayView = Boolean(task._selected_date && task._selected_date !== now.toLocaleDateString('en-CA'));
    const baseReadOnly = readOnly || task.status === 'approved' || isBeforeStart || isNonTodayView;
    const beforeCount = task.evidences?.filter(evidence => evidence.type === 'before').length || 0;
    const afterCount = task.evidences?.filter(evidence => evidence.type === 'after').length || 0;
    const canUploadBefore = !resultOnly && !baseReadOnly && (
        typeof task.review_summary?.can_upload_before === 'boolean'
            ? task.review_summary.can_upload_before && beforeCount === 0
            : !isPastDue && beforeCount === 0
    );
    const canUploadAfter = !baseReadOnly && (task.review_summary ? task.review_summary.can_upload_after : !isPastDue && afterCount < 3);
    return { canUploadBefore, canUploadAfter, isBeforeStart, isReadOnly: baseReadOnly || (!canUploadBefore && !canUploadAfter) };
}

export function isDeadlineUploadError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const maybe = error as { payload?: { error_code?: string; message?: string }; message?: string };
    const code = maybe.payload?.error_code;
    if (code === 'TASK_DUE_PASSED') return true;
    const message = String(maybe.payload?.message || maybe.message || '');
    if (code === 'EVIDENCE_UPLOAD_REJECTED' && /(tenggat|batas waktu)/i.test(message)) {
        return true;
    }
    return false;
}

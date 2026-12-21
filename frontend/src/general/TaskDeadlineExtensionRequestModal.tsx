import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, ImagePlus, LoaderCircle, X } from 'lucide-react';
import { compressImage } from '../utils/imageCompressor';

export interface DeadlineExtensionErrorContext {
    referenceId?: string;
    errorCode?: string;
    serverTime?: string;
    clientTime?: string;
}

interface TaskDeadlineExtensionRequestModalProps {
    open: boolean;
    task: any;
    errorContext?: DeadlineExtensionErrorContext | null;
    onClose: () => void;
    onSuccess: (updatedTask: any) => void;
}

const formatWibTime = (value?: string | null) => {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'short',
    }).format(date);
};

export default function TaskDeadlineExtensionRequestModal({
    open,
    task,
    errorContext,
    onClose,
    onSuccess,
}: TaskDeadlineExtensionRequestModalProps) {
    const [reason, setReason] = useState('');
    const [proofFile, setProofFile] = useState<File | null>(null);
    const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setReason('');
        setProofFile(null);
        setError(null);
    }, [open, task?.task_id, task?.id]);

    useEffect(() => {
        if (!proofFile) {
            setProofPreviewUrl(null);
            return;
        }
        const url = URL.createObjectURL(proofFile);
        setProofPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [proofFile]);

    if (!open || !task) return null;

    const taskId = task.task_id || task.id;
    const summary = task.deadline_extension_summary;
    const attemptsUsed = summary?.attempts_used ?? 0;
    const maxAttempts = summary?.max_attempts ?? 3;

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0] || null;
        event.target.value = '';
        if (!file) return;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            setError('Bukti harus berupa gambar JPG, PNG, atau WebP.');
            return;
        }
        setError(null);
        setProofFile(file);
    };

    const handleSubmit = async () => {
        const trimmedReason = reason.trim();
        if (!trimmedReason) {
            setError('Alasan pengajuan wajib diisi.');
            return;
        }
        if (!proofFile) {
            setError('Foto bukti (misalnya screenshot jam HP / pesan error) wajib diunggah.');
            return;
        }

        setSubmitting(true);
        setError(null);
        try {
            const compressedProof = await compressImage(proofFile, 1600, 1600, 0.85);
            const formData = new FormData();
            formData.append('reason', trimmedReason);
            formData.append('proof', compressedProof);
            if (errorContext?.referenceId) formData.append('error_reference_id', errorContext.referenceId);
            if (errorContext?.errorCode) formData.append('error_code', errorContext.errorCode);
            if (errorContext?.serverTime) formData.append('reported_server_time', errorContext.serverTime);
            if (errorContext?.clientTime) formData.append('reported_client_time', errorContext.clientTime);

            const response = await fetch(`/api/tasks/${taskId}/deadline-extension-requests`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${localStorage.getItem('auth_token')}`,
                    Accept: 'application/json',
                },
                body: formData,
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) {
                const validationMsg = payload?.errors
                    ? (Object.values(payload.errors).flat()[0] as string | undefined)
                    : undefined;
                throw new Error(validationMsg || payload?.message || 'Pengajuan perpanjangan tenggat gagal dikirim.');
            }

            onSuccess(payload.task);
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Pengajuan perpanjangan tenggat gagal dikirim.');
        } finally {
            setSubmitting(false);
        }
    };

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Ajukan Perpanjang Tenggat"
            className="fixed inset-0 z-[10050] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        >
            <div className="w-full max-h-[92vh] overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:max-w-md sm:rounded-3xl">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-black text-gray-900">Ajukan Perpanjang Tenggat</h2>
                        <p className="mt-1 text-xs text-gray-500">
                            {task.title || 'Tugas'} • Pengajuan {Math.min(attemptsUsed + 1, maxAttempts)}/{maxAttempts}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="rounded-full p-2 text-gray-400 hover:bg-gray-100 disabled:opacity-50"
                        aria-label="Tutup"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="mt-4 rounded-2xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-800">
                    <p className="flex items-center gap-1.5 font-bold">
                        <Clock3 size={14} />
                        Tenggat saat ini: {formatWibTime(task.due_at)}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-amber-700">
                        Jika disetujui, supervisor dapat menambah tenggat 5–15 menit dari waktu server saat persetujuan diberikan.
                    </p>
                </div>

                {errorContext && (errorContext.referenceId || errorContext.serverTime || errorContext.clientTime) && (
                    <div className="mt-3 rounded-2xl border border-purple-100 bg-purple-50 p-3 text-[11px] text-purple-900">
                        <p className="font-bold">Data error otomatis terlampir:</p>
                        {errorContext.referenceId && <p className="mt-1">Referensi: <span className="font-mono font-bold">{errorContext.referenceId}</span></p>}
                        {errorContext.clientTime && <p>Waktu HP: {formatWibTime(errorContext.clientTime)}</p>}
                        {errorContext.serverTime && <p>Waktu server: {formatWibTime(errorContext.serverTime)}</p>}
                    </div>
                )}

                <label className="mt-4 block text-xs font-black text-gray-700">
                    Alasan <span className="text-red-500">*</span>
                </label>
                <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="Contoh: Jam HP masih 12.55 WIB tetapi server menolak karena jam server sudah 13.12 WIB."
                    className="mt-1.5 w-full resize-none rounded-2xl border border-gray-200 bg-gray-50 p-3.5 text-sm outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-purple-100"
                />

                <label className="mt-4 block text-xs font-black text-gray-700">
                    Foto Bukti Screenshot <span className="text-red-500">*</span>
                </label>
                <p className="mt-0.5 text-[11px] text-gray-400">
                    Lampirkan screenshot pesan error atau jam HP sebagai bukti untuk diperiksa supervisor.
                </p>

                <label className="mt-2 flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 p-4 text-center transition hover:border-primary hover:bg-purple-50">
                    <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleFileChange}
                        className="sr-only"
                        disabled={submitting}
                    />
                    {proofPreviewUrl ? (
                        <div className="w-full">
                            <img src={proofPreviewUrl} alt="Preview bukti" className="mx-auto max-h-48 rounded-xl object-contain" />
                            <p className="mt-2 text-xs font-bold text-primary">Ketuk untuk ganti foto bukti</p>
                        </div>
                    ) : (
                        <>
                            <ImagePlus size={26} className="text-gray-400" />
                            <span className="mt-2 text-xs font-bold text-gray-600">Pilih Foto Bukti (JPG/PNG/WebP)</span>
                        </>
                    )}
                </label>

                {error && (
                    <div className="mt-4 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">
                        {error}
                    </div>
                )}

                <div className="mt-5 flex gap-2.5">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="flex-1 rounded-2xl bg-gray-100 py-3.5 text-sm font-bold text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                    >
                        Batal
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={submitting}
                        className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 text-sm font-black text-white shadow-lg hover:opacity-95 disabled:opacity-60"
                    >
                        {submitting && <LoaderCircle size={16} className="animate-spin" />}
                        {submitting ? 'Mengirim...' : 'Kirim Pengajuan'}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}

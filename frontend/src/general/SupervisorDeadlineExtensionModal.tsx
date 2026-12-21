import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Clock3, Image as ImageIcon, LoaderCircle, RefreshCw, Search, X } from 'lucide-react';

interface SupervisorDeadlineExtensionModalProps {
    open: boolean;
    onClose: () => void;
    onChanged: () => void;
}

interface ExtensionRequestItem {
    id: number;
    task_id: number;
    attempt: number;
    status: 'pending' | 'approved' | 'rejected' | string;
    reason: string;
    proof_url: string;
    error_reference_id?: string | null;
    error_code?: string | null;
    reported_server_time?: string | null;
    reported_client_time?: string | null;
    original_due_at?: string | null;
    approved_extension_minutes?: number | null;
    approved_due_at?: string | null;
    rejection_reason?: string | null;
    reviewed_at?: string | null;
    created_at?: string | null;
    task?: {
        id: number;
        title?: string;
        status?: string;
        due_at?: string | null;
        has_before_evidence?: boolean;
    } | null;
    requester?: { id: string; name: string } | null;
    reviewer?: { id: string; name: string } | null;
}

interface Pagination {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
}

type RequestTab = 'pending' | 'history';

const emptyPagination: Pagination = { current_page: 1, last_page: 1, per_page: 8, total: 0 };

const formatWib = (value?: string | null) => {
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

function ProofThumbnail({ proofUrl, onPreview }: { proofUrl: string; onPreview: (url: string) => void }) {
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        let createdUrl: string | null = null;
        setFailed(false);
        setBlobUrl(null);

        const loadProof = async () => {
            try {
                const response = await fetch(proofUrl, {
                    headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
                });
                if (!response.ok) throw new Error('Failed');
                const blob = await response.blob();
                createdUrl = URL.createObjectURL(blob);
                if (active) setBlobUrl(createdUrl);
                else URL.revokeObjectURL(createdUrl);
            } catch {
                if (active) setFailed(true);
            }
        };

        void loadProof();
        return () => {
            active = false;
            if (createdUrl) URL.revokeObjectURL(createdUrl);
        };
    }, [proofUrl]);

    if (failed) {
        return (
            <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-xl border border-red-100 bg-red-50 text-[10px] font-semibold text-red-500">
                <AlertCircle size={16} />
                <span className="mt-1">Gagal muat</span>
            </div>
        );
    }

    if (!blobUrl) {
        return (
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-400">
                <LoaderCircle size={18} className="animate-spin" />
            </div>
        );
    }

    return (
        <button
            type="button"
            onClick={() => onPreview(blobUrl)}
            className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-100 shadow-sm"
            title="Perbesar foto bukti"
        >
            <img src={blobUrl} alt="Bukti pengajuan" className="h-full w-full object-cover transition group-hover:scale-105" />
            <span className="absolute inset-0 flex items-end justify-center bg-black/0 pb-1 text-[9px] font-bold text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                Lihat
            </span>
        </button>
    );
}

export default function SupervisorDeadlineExtensionModal({
    open,
    onClose,
    onChanged,
}: SupervisorDeadlineExtensionModalProps) {
    const [requests, setRequests] = useState<ExtensionRequestItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [savingId, setSavingId] = useState<number | null>(null);
    const [rejectingId, setRejectingId] = useState<number | null>(null);
    const [rejectionReason, setRejectionReason] = useState('');
    const [minutesById, setMinutesById] = useState<Record<number, number>>({});
    const [error, setError] = useState<string | null>(null);
    const [serverTime, setServerTime] = useState<string | null>(null);
    const [tab, setTab] = useState<RequestTab>('pending');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState<Pagination>(emptyPagination);
    const [pendingCount, setPendingCount] = useState(0);
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    const loadRequestRef = useRef(0);

    const load = async (nextPage = page, nextTab = tab, nextSearch = search) => {
        const requestId = ++loadRequestRef.current;
        setLoading(true);
        setError(null);
        try {
            const query = new URLSearchParams({ tab: nextTab, page: String(nextPage), per_page: '8' });
            if (nextSearch.trim()) query.set('search', nextSearch.trim());
            const response = await fetch(`/api/supervisor/deadline-extension-requests?${query}`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}`, Accept: 'application/json' },
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(payload?.message || `Permintaan tidak dapat dimuat (${response.status}).`);
            if (requestId !== loadRequestRef.current) return;
            setRequests(payload.requests || []);
            setPendingCount(Number(payload.pending_count || 0));
            setServerTime(payload.server_time || null);
            const nextPagination = payload.pagination || emptyPagination;
            setPagination(nextPagination);
            if (nextPage > nextPagination.last_page) setPage(Math.max(1, nextPagination.last_page));
        } catch (loadError) {
            if (requestId !== loadRequestRef.current) return;
            setRequests([]);
            setPagination(emptyPagination);
            setError(loadError instanceof Error ? loadError.message : 'Permintaan tidak dapat dimuat.');
        } finally {
            if (requestId === loadRequestRef.current) setLoading(false);
        }
    };

    useEffect(() => {
        if (!open) return;
        const timer = window.setTimeout(() => void load(page, tab, search), search.trim() ? 300 : 0);
        return () => {
            window.clearTimeout(timer);
            loadRequestRef.current += 1;
        };
    }, [open, page, search, tab]);

    const getMinutesFor = (id: number) => minutesById[id] ?? 10;

    const review = async (id: number, decision: 'approved' | 'rejected') => {
        if (decision === 'rejected' && !rejectionReason.trim()) {
            setError('Alasan penolakan wajib diisi.');
            return;
        }
        const extensionMinutes = getMinutesFor(id);
        if (decision === 'approved' && (!Number.isInteger(extensionMinutes) || extensionMinutes < 5 || extensionMinutes > 15)) {
            setError('Durasi perpanjangan harus antara 5 sampai 15 menit.');
            return;
        }

        setSavingId(id);
        setError(null);
        try {
            const response = await fetch(`/api/supervisor/deadline-extension-requests/${id}/review`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${localStorage.getItem('auth_token')}`,
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    decision,
                    extension_minutes: decision === 'approved' ? extensionMinutes : null,
                    rejection_reason: decision === 'rejected' ? rejectionReason.trim() : null,
                }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok) {
                const validationMsg = payload?.errors
                    ? (Object.values(payload.errors).flat()[0] as string | undefined)
                    : undefined;
                throw new Error(validationMsg || payload?.message || 'Keputusan gagal disimpan.');
            }
            setRejectingId(null);
            setRejectionReason('');
            await load(page, tab, search);
            onChanged();
        } catch (reviewError) {
            setError(reviewError instanceof Error ? reviewError.message : 'Keputusan gagal disimpan.');
        } finally {
            setSavingId(null);
        }
    };

    if (!open) return null;

    return createPortal(
        <>
            <div className="fixed inset-0 z-[10020] flex items-end justify-center bg-black/45 p-0 backdrop-blur-sm sm:items-center sm:p-5">
                <div className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-3xl sm:rounded-3xl">
                    <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 sm:px-6 sm:py-5">
                        <div>
                            <h2 className="text-lg font-black text-gray-900 sm:text-xl">Permintaan Perpanjang Tenggat</h2>
                            <p className="mt-1 text-xs text-gray-500">
                                Perpanjangan 5–15 menit dihitung dari jam server saat disetujui
                                {serverTime ? ` (server: ${formatWib(serverTime)})` : ''}.
                            </p>
                        </div>
                        <button type="button" onClick={onClose} className="rounded-full p-2 text-gray-400 hover:bg-gray-100" aria-label="Tutup">
                            <X size={20} />
                        </button>
                    </div>

                    <div className="space-y-3 border-b border-gray-100 bg-white px-5 py-3.5">
                        <div className="grid grid-cols-2 rounded-xl bg-gray-50 p-1">
                            <button
                                type="button"
                                onClick={() => { setTab('pending'); setPage(1); setRejectingId(null); setRejectionReason(''); }}
                                className={`rounded-lg px-3 py-2 text-xs font-black transition ${tab === 'pending' ? 'bg-white text-primary shadow-sm' : 'text-gray-400'}`}
                            >
                                Menunggu
                                {pendingCount > 0 && (
                                    <span className="ml-1.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] text-white">
                                        {pendingCount > 99 ? '99+' : pendingCount}
                                    </span>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => { setTab('history'); setPage(1); setRejectingId(null); setRejectionReason(''); }}
                                className={`rounded-lg px-3 py-2 text-xs font-black transition ${tab === 'history' ? 'bg-white text-primary shadow-sm' : 'text-gray-400'}`}
                            >
                                Riwayat
                            </button>
                        </div>
                        <label className="relative block">
                            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input
                                type="search"
                                value={search}
                                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                                placeholder="Cari NIK, nama crew, judul tugas, atau referensi..."
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-11 pr-4 text-sm outline-none transition focus:border-primary focus:bg-white"
                            />
                        </label>
                    </div>

                    <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 p-4 sm:p-5">
                        {error && !loading && (
                            <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                                {error}
                            </div>
                        )}
                        {loading && (
                            <div className="flex justify-center py-14 text-primary">
                                <LoaderCircle className="animate-spin" />
                            </div>
                        )}
                        {!loading && requests.length === 0 && (
                            <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-14 text-center">
                                <Clock3 size={28} className="mx-auto text-gray-300" />
                                <p className="mt-3 text-sm font-bold text-gray-500">
                                    {tab === 'pending' ? 'Tidak ada permintaan yang menunggu.' : 'Belum ada riwayat keputusan.'}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => void load(page, tab, search)}
                                    className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-600 hover:bg-gray-200"
                                >
                                    <RefreshCw size={12} /> Muat Ulang
                                </button>
                            </div>
                        )}

                        {!loading && requests.map((item) => {
                            const isPending = item.status === 'pending';
                            const isSaving = savingId === item.id;
                            const isRejecting = rejectingId === item.id;
                            const minutes = getMinutesFor(item.id);

                            return (
                                <div key={item.id} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                                    <div className="flex items-start gap-3">
                                        <ProofThumbnail proofUrl={item.proof_url} onPreview={setPreviewImageUrl} />
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <p className="text-sm font-black text-gray-900">
                                                    {item.requester?.name || item.requester?.id}
                                                </p>
                                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500">
                                                    {item.requester?.id}
                                                </span>
                                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                                    item.status === 'approved'
                                                        ? 'bg-green-100 text-green-700'
                                                        : item.status === 'rejected'
                                                            ? 'bg-red-100 text-red-700'
                                                            : 'bg-amber-100 text-amber-700'
                                                }`}>
                                                    {item.status === 'approved' ? 'Disetujui' : item.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                                                </span>
                                                <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-primary">
                                                    #{item.attempt}/3
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs font-bold text-gray-700">
                                                {item.task?.title || `Tugas #${item.task_id}`}
                                            </p>
                                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                                                <span>Tenggat awal: {formatWib(item.original_due_at)}</span>
                                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                                    <ImageIcon size={10} />
                                                    {item.task?.has_before_evidence ? 'Sudah ada foto Before' : 'Belum ada bukti'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {(item.error_reference_id || item.reported_client_time || item.reported_server_time) && (
                                        <div className="mt-3 grid grid-cols-1 gap-1 rounded-xl bg-purple-50 px-3 py-2 text-[11px] text-purple-900 sm:grid-cols-3">
                                            {item.error_reference_id && (
                                                <p>Ref: <span className="font-mono font-bold">{item.error_reference_id}</span></p>
                                            )}
                                            {item.reported_client_time && (
                                                <p>HP: <span className="font-semibold">{formatWib(item.reported_client_time)}</span></p>
                                            )}
                                            {item.reported_server_time && (
                                                <p>Server: <span className="font-semibold">{formatWib(item.reported_server_time)}</span></p>
                                            )}
                                        </div>
                                    )}

                                    <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-700">
                                        {item.reason}
                                    </p>

                                    {item.status === 'approved' && (
                                        <p className="mt-2 rounded-xl bg-green-50 px-3 py-2 text-xs font-semibold text-green-700">
                                            Diperpanjang +{item.approved_extension_minutes} menit sampai {formatWib(item.approved_due_at)}
                                            {item.reviewer ? ` oleh ${item.reviewer.name}` : ''}.
                                        </p>
                                    )}
                                    {item.status === 'rejected' && item.rejection_reason && (
                                        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                                            Ditolak{item.reviewer ? ` oleh ${item.reviewer.name}` : ''}: {item.rejection_reason}
                                        </p>
                                    )}

                                    {isPending && (
                                        <div className="mt-3 border-t border-gray-100 pt-3">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-[11px] font-bold text-gray-600">Tambah (menit):</span>
                                                {[5, 10, 15].map((preset) => (
                                                    <button
                                                        key={preset}
                                                        type="button"
                                                        onClick={() => setMinutesById((prev) => ({ ...prev, [item.id]: preset }))}
                                                        className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                                                            minutes === preset
                                                                ? 'bg-primary text-white'
                                                                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                                        }`}
                                                    >
                                                        +{preset} mnt
                                                    </button>
                                                ))}
                                                <input
                                                    type="number"
                                                    min={5}
                                                    max={15}
                                                    value={minutes}
                                                    onChange={(event) => {
                                                        const parsed = Number(event.target.value);
                                                        setMinutesById((prev) => ({ ...prev, [item.id]: parsed }));
                                                    }}
                                                    className="w-16 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-center text-xs font-bold outline-none focus:border-primary"
                                                    aria-label="Durasi perpanjangan menit"
                                                />
                                                <div className="ml-auto flex gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={isSaving}
                                                        onClick={() => {
                                                            setRejectingId(isRejecting ? null : item.id);
                                                            setRejectionReason('');
                                                        }}
                                                        className="rounded-xl bg-red-50 px-3 py-2 text-xs font-black text-red-600 hover:bg-red-100 disabled:opacity-50"
                                                    >
                                                        Tolak
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isSaving}
                                                        onClick={() => void review(item.id, 'approved')}
                                                        className="inline-flex items-center gap-1 rounded-xl bg-green-600 px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-green-700 disabled:opacity-50"
                                                    >
                                                        {isSaving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />}
                                                        Setujui
                                                    </button>
                                                </div>
                                            </div>

                                            {isRejecting && (
                                                <div className="mt-3 space-y-2 rounded-xl border border-red-100 bg-red-50/70 p-3">
                                                    <textarea
                                                        value={rejectionReason}
                                                        onChange={(event) => setRejectionReason(event.target.value)}
                                                        rows={2}
                                                        maxLength={1000}
                                                        placeholder="Tulis alasan penolakan (wajib)..."
                                                        className="w-full resize-none rounded-xl border border-red-200 bg-white p-2.5 text-xs outline-none focus:border-red-400"
                                                    />
                                                    <div className="flex justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => { setRejectingId(null); setRejectionReason(''); }}
                                                            className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-gray-600"
                                                        >
                                                            Batal
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={isSaving}
                                                            onClick={() => void review(item.id, 'rejected')}
                                                            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-black text-white hover:bg-red-700 disabled:opacity-50"
                                                        >
                                                            Konfirmasi Tolak
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {pagination.last_page > 1 && (
                        <div className="flex items-center justify-between border-t border-gray-100 bg-white px-5 py-3 text-xs text-gray-500">
                            <span>Halaman {pagination.current_page} / {pagination.last_page} ({pagination.total} data)</span>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={page <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="rounded-lg bg-gray-100 p-1.5 disabled:opacity-40"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <button
                                    type="button"
                                    disabled={page >= pagination.last_page}
                                    onClick={() => setPage((p) => Math.min(pagination.last_page, p + 1))}
                                    className="rounded-lg bg-gray-100 p-1.5 disabled:opacity-40"
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {previewImageUrl && (
                <div
                    className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/85 p-4"
                    onClick={() => setPreviewImageUrl(null)}
                >
                    <button
                        type="button"
                        onClick={() => setPreviewImageUrl(null)}
                        className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
                        aria-label="Tutup pratinjau"
                    >
                        <X size={24} />
                    </button>
                    <img
                        src={previewImageUrl}
                        alt="Pratinjau bukti penuh"
                        className="max-h-[90vh] max-w-full rounded-2xl object-contain shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                    />
                </div>
            )}
        </>,
        document.body
    );
}

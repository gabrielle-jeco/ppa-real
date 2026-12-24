import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Clock3, X, Image as ImageIcon } from 'lucide-react';
import MobileEvidenceListModal from './MobileEvidenceListModal';
import MobileCrewTaskPreview, { type MobileEvidencePreviewControls } from './MobileCrewTaskPreview';
import MobileActionModal from '../general/MobileActionModal';
import MobileCameraCapture from '../general/MobileCameraCapture';
import TaskDeadlineExtensionRequestModal, { type DeadlineExtensionErrorContext } from '../general/TaskDeadlineExtensionRequestModal';
import { compressImage } from '../utils/imageCompressor';
import { EvidenceUploadRequestError, formatEvidenceUploadError } from '../utils/evidenceUploadError';
import { getMobileEvidenceAccess, isDeadlineUploadError } from '../utils/mobileTaskEvidence';
import { validateEvidenceFile } from '../utils/managerAssignments';

interface MobileTaskExecutionProps {
    task: any;
    onClose: () => void;
    onUpload: (formData: FormData) => Promise<void>;
    onDelete?: (evidenceId: number) => Promise<void>;
    onTaskUpdated?: (updatedTask: any) => void;
    readOnly?: boolean;
    resultOnly?: boolean;
    renderEvidenceThumbnail?: (evidence: any) => React.ReactNode;
    renderEvidencePreview?: (evidence: any, controls?: MobileEvidencePreviewControls) => React.ReactNode;
    onDownloadEvidence?: (evidence: any) => void;

}

export default function MobileTaskExecution({ task, onClose, onUpload, onDelete, onTaskUpdated, readOnly = false, resultOnly = false, renderEvidenceThumbnail, renderEvidencePreview, onDownloadEvidence }: MobileTaskExecutionProps) {
    const viewDate = task._selected_date;

    const getInitialPreview = (imgUrl: string | null) => {
        if (!imgUrl) return null;
        return imgUrl.startsWith('http') || imgUrl.startsWith('blob:') || imgUrl.startsWith('/storage/') ? imgUrl : `/storage/${imgUrl}`;
    };

    const beforeEvidences = task.evidences?.filter((e: any) => e.type === 'before') || [];
    const afterEvidences = task.evidences?.filter((e: any) => e.type === 'after') || [];
    const { canUploadBefore, canUploadAfter, isReadOnly } = getMobileEvidenceAccess(task, { resultOnly, readOnly });
    const fileInput = useRef<HTMLInputElement>(null);

    // View States
    const [showHistory, setShowHistory] = useState(false); // Acts as "Preview Mode"
    const [showEvidenceList, setShowEvidenceList] = useState(isReadOnly); // Acts as "List Mode" (Init with ReadOnly)

    useEffect(() => {
        if (isReadOnly) setShowEvidenceList(true);
    }, [isReadOnly]);

    const beforePreview = beforeEvidences.length > 0 ? getInitialPreview(beforeEvidences[beforeEvidences.length - 1].file_path) : null;
    const afterPreview = afterEvidences.length > 0 ? getInitialPreview(afterEvidences[afterEvidences.length - 1].file_path) : null;

    // Loading State
    const [isUploading, setIsUploading] = useState(false);

    // Preview State
    const [activeTab, setActiveTab] = useState<'before' | 'after'>(resultOnly ? 'after' : 'before');

    useEffect(() => {
        if (resultOnly) setActiveTab('after');
    }, [resultOnly]);

    // Modal State
    const [showActionModal, setShowActionModal] = useState(false);
    const [activeUploadType, setActiveUploadType] = useState<'before' | 'after' | null>(null);
    const [initialPreviewIndex, setInitialPreviewIndex] = useState(0);

    // Camera State
    const [showCamera, setShowCamera] = useState(false);

    // Deadline extension & upload error modal state (Crew flow)
    const [uploadErrorState, setUploadErrorState] = useState<{
        text: string;
        isDeadline: boolean;
        context: DeadlineExtensionErrorContext;
    } | null>(null);
    const [showExtensionModal, setShowExtensionModal] = useState(false);
    const [extensionErrorContext, setExtensionErrorContext] = useState<DeadlineExtensionErrorContext | null>(null);

    const extensionSummary = !resultOnly ? task.deadline_extension_summary : null;
    const latestExtension = extensionSummary?.latest_request || null;
    const canRequestExtension = !resultOnly && !readOnly && Boolean(extensionSummary?.can_request);
    const isLocallyPastDue = Boolean(task.due_at && new Date(task.due_at) < new Date());
    const showExtensionSection = !resultOnly && !readOnly && (isLocallyPastDue || Boolean(latestExtension));

    const openExtensionModal = (context: DeadlineExtensionErrorContext | null = null) => {
        setExtensionErrorContext(context);
        setUploadErrorState(null);
        setShowExtensionModal(true);
    };

    const formatExtensionDueTime = (value?: string | null) => {
        if (!value) return '';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return new Intl.DateTimeFormat('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        }).format(date) + ' WIB';
    };

    const extensionActionNode = showExtensionSection ? (
        <div className="space-y-2">
            {latestExtension?.status === 'pending' && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                    <p className="font-bold">Perpanjangan tenggat sedang menunggu review supervisor.</p>
                    <p className="mt-0.5 text-[11px] text-amber-700">Pengajuan {extensionSummary.attempts_used}/{extensionSummary.max_attempts}.</p>
                </div>
            )}
            {latestExtension?.status === 'approved' && (
                <div className="rounded-2xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs text-green-800">
                    <p className="font-bold">Tenggat diperpanjang +{latestExtension.approved_extension_minutes} menit</p>
                    {latestExtension.approved_due_at && (
                        <p className="mt-0.5 text-[11px] text-green-700">Batas baru: {formatExtensionDueTime(latestExtension.approved_due_at)}.</p>
                    )}
                </div>
            )}
            {latestExtension?.status === 'rejected' && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                    <p className="font-bold">Pengajuan perpanjangan ditolak</p>
                    {latestExtension.rejection_reason && (
                        <p className="mt-0.5 text-[11px] text-red-700">Alasan: {latestExtension.rejection_reason}</p>
                    )}
                </div>
            )}
            {canRequestExtension && (
                <button
                    type="button"
                    onClick={() => openExtensionModal(null)}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 py-2.5 text-xs font-black text-amber-800 transition hover:bg-amber-100 active:scale-95"
                >
                    <Clock3 size={15} />
                    Ajukan Perpanjang Tenggat
                </button>
            )}
        </div>
    ) : null;

    const handleSlotClick = (type: 'before' | 'after') => {
        if (type === 'before' && !canUploadBefore) return;
        if (type === 'after' && !canUploadAfter) return;

        setActiveUploadType(type);
        setShowActionModal(true);
    };

    const openCamera = () => {
        setShowCamera(true);
        setShowActionModal(false);
    };

    const handleCameraCapture = async (file: File) => {
        setShowCamera(false);
        if (!activeUploadType) return;

        // Immediate Upload with Compression
        setIsUploading(true);
        try {
            const compressedFile = await compressImage(file, 1200, 1200, 0.7);
            const formData = new FormData();
            if (viewDate) formData.append('action_date', viewDate);
            formData.append(`${activeUploadType}[]`, compressedFile);

            await onUpload(formData);
        } catch (error: unknown) {
            console.error(error);
            const text = formatEvidenceUploadError(error, task);
            if (!resultOnly) {
                const requestError = error instanceof EvidenceUploadRequestError ? error : null;
                setUploadErrorState({
                    text,
                    isDeadline: isDeadlineUploadError(error),
                    context: {
                        referenceId: requestError?.payload?.reference_id,
                        errorCode: requestError?.payload?.error_code,
                        serverTime: requestError?.payload?.server_time || requestError?.responseServerTime || undefined,
                        clientTime: new Date().toISOString(),
                    },
                });
            } else {
                alert(text);
            }
        } finally {
            setIsUploading(false);
        }
    };

    const handleFileUpload = async (file: File) => {
        if (!resultOnly || !canUploadAfter || isUploading) return;
        const problem = validateEvidenceFile(file);
        if (problem) { alert(problem); return; }
        setIsUploading(true);
        try {
            const uploadFile = /\.xlsx$/i.test(file.name) ? file : await compressImage(file, 1200, 1200, 0.7);
            const data = new FormData();
            if (viewDate) data.append('action_date', viewDate);
            data.append('after[]', uploadFile);
            await onUpload(data);
        } catch (error) { alert(formatEvidenceUploadError(error, task)); }
        finally { setIsUploading(false); }
    };

    const handleClose = () => {
        if (showEvidenceList) {
            if (isReadOnly) {
                onClose(); // Close app/modal directly if read-only
            } else {
                // Level 2: Close List -> Return to Upload View
                setShowEvidenceList(false);
            }
        } else {
            // Level 3: Close Entire Modal -> Return to Dashboard
            onClose();
        }
    };

    const handleHistoryClick = () => {
        // Open List View
        setShowActionModal(false);
        setShowEvidenceList(true);
    };

    const handleDeleteEvidence = async (evidenceId: number) => {
        if (isReadOnly || !onDelete) return; // Prevent delete in read-only mode

        try {
            await onDelete(evidenceId);
        } catch (error) {
            console.error("Delete failed", error);
        }
    };

    // STACKED RENDER
    return (
        <>
            {resultOnly&&<input ref={fileInput} aria-label="Pilih bukti tugas" type="file" accept=".jpg,.jpeg,.png,.webp,.xlsx" className="sr-only" disabled={isUploading||!canUploadAfter} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void handleFileUpload(file);}}/>}
            {showCamera && (
                <MobileCameraCapture
                    onCapture={handleCameraCapture}
                    onClose={() => setShowCamera(false)}
                />
            )}

            {/* 1. Underlying Upload View */}
            {!isReadOnly && (
                <div key="upload-view" role="dialog" aria-modal="true" aria-label="Unggah Bukti" className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={handleClose}></div>

                    {/* Modal Content */}
                    <div className="bg-white w-full max-w-sm rounded-[2rem] p-6 shadow-2xl z-10 animate-fade-in-up">

                        <div className="flex justify-between items-center mb-4">
                            <h3 className="font-bold text-gray-800 text-lg">Unggah Bukti</h3>
                            <button onClick={handleClose} className="p-2 bg-gray-100 rounded-full text-gray-500 hover:bg-gray-200">
                                <X size={20} />
                            </button>
                        </div>

                        {task.review_summary?.latest_after_status === 'rejected' && (
                            <div className="mb-5 rounded-2xl bg-red-50 px-4 py-3 text-xs text-red-700">
                                <p className="font-bold">{resultOnly ? 'Bukti ditolak' : 'Bukti after ditolak'}</p>
                                <p className="mt-1">{afterEvidences[afterEvidences.length - 1]?.rejection_reason}</p>
                                {canUploadAfter && <p className="mt-2 font-semibold">Silakan unggah revisi attempt berikutnya.</p>}
                            </div>
                        )}

                        {/* Upload Grid */}
                        <div className="grid grid-cols-2 gap-4 mb-6">
                            {/* Before Button Slot */}
                            {!resultOnly&&<div className="relative group">
                                <div
                                    onClick={() => handleSlotClick('before')}
                                    className={`aspect-square bg-gray-50 border-2 border-dashed border-gray-200 rounded-3xl flex flex-col items-center justify-center gap-3 active:scale-95 transition-transform ${isUploading ? 'opacity-50 pointer-events-none' : ''} ${canUploadBefore ? 'cursor-pointer hover:border-blue-400 hover:bg-blue-50' : 'cursor-default opacity-70'}`}
                                >
                                    {beforePreview ? (
                                        <div className="relative w-full h-full">
                                            <img src={beforePreview} alt="Before" className="w-full h-full object-cover rounded-3xl shadow-sm opacity-60" />
                                            {/* Count Badge Overlay */}
                                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/10 rounded-3xl backdrop-blur-[1px]">
                                                <div className="bg-blue-500/90 text-white font-bold text-xl px-4 py-2 rounded-2xl shadow flex items-center gap-2">
                                                    <Camera size={20} />
                                                    +{beforeEvidences.length}
                                                </div>
                                                <span className="text-white font-bold text-xs mt-2 drop-shadow-md">Sebelum</span>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="bg-white p-3 rounded-full shadow-sm text-gray-400 group-hover:text-blue-500 transition-colors">
                                                <Camera size={24} />
                                            </div>
                                            <span className="font-bold text-gray-500 text-sm group-hover:text-blue-600">Sebelum</span>
                                            {!canUploadBefore && (
                                                <span className="text-[10px] text-gray-400 text-center px-3">Maks. 1 foto</span>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>}

                            {/* After Button Slot */}
                            <div className={resultOnly ? 'relative group col-span-2 mx-auto' : 'relative group'} style={resultOnly ? { width: 'calc((100% - 1rem) / 2)' } : undefined}>
                                <div role={resultOnly ? 'button' : undefined} aria-label={resultOnly ? 'Unggah bukti hasil' : undefined} aria-disabled={resultOnly ? isUploading || !canUploadAfter : undefined}
                                    onClick={() => handleSlotClick('after')}
                                    className={`aspect-square bg-gray-50 border-2 border-dashed border-gray-200 rounded-3xl flex flex-col items-center justify-center gap-3 active:scale-95 transition-transform ${isUploading ? 'opacity-50 pointer-events-none' : ''} ${canUploadAfter ? (resultOnly ? 'cursor-pointer hover:border-blue-400 hover:bg-blue-50' : 'cursor-pointer hover:border-purple-400 hover:bg-purple-50') : 'cursor-default opacity-70'}`}
                                >
                                    {afterPreview ? (
                                        <div className="relative w-full h-full">
                                            <div className="w-full h-full rounded-3xl overflow-hidden shadow-sm opacity-60">{renderEvidenceThumbnail ? renderEvidenceThumbnail(afterEvidences[afterEvidences.length - 1]) : <img src={afterPreview} alt="After" className="w-full h-full object-cover" />}</div>
                                            {/* Count Badge Overlay */}
                                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/10 rounded-3xl backdrop-blur-[1px]">
                                                <div className={`${resultOnly ? 'bg-blue-500/90' : 'bg-purple-500/90'} text-white font-bold text-xl px-4 py-2 rounded-2xl shadow flex items-center gap-2`}>
                                                    <ImageIcon size={20} />
                                                    +{afterEvidences.length}
                                                </div>
                                                <span className="text-white font-bold text-xs mt-2 drop-shadow-md">{resultOnly ? 'Bukti Hasil' : 'Sesudah'}</span>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div className={`bg-white p-3 rounded-full shadow-sm text-gray-400 ${resultOnly ? 'group-hover:text-blue-500' : 'group-hover:text-purple-500'} transition-colors`}>
                                                <ImageIcon size={24} />
                                            </div>
                                            <span className={`font-bold text-gray-500 text-sm ${resultOnly ? 'group-hover:text-blue-600' : 'group-hover:text-purple-600'}`}>{resultOnly ? 'Bukti Hasil' : 'Sesudah'}</span>
                                            {!canUploadAfter && (
                                                <span className="text-[10px] text-gray-400 text-center px-3">{resultOnly ? 'Unggah terkunci' : 'Maks. 3 foto'}</span>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>

                        {extensionActionNode && <div className="mb-4">{extensionActionNode}</div>}

                        {/* Footer Actions (History & Done) */}
                        <div className="flex items-center gap-3">
                            <button
                                onClick={handleHistoryClick}
                                className="flex-1 bg-gray-100 text-gray-700 font-bold py-3.5 rounded-full shadow-sm active:scale-95 transition-transform text-sm hover:bg-gray-200"
                            >
                                Riwayat
                            </button>
                            <button
                                onClick={handleClose}
                                className="flex-1 bg-blue-600 text-white font-bold py-3.5 rounded-full shadow-lg active:scale-95 transition-transform text-sm hover:bg-blue-700"
                            >
                                Selesai
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Action Popup Modal */}
            <MobileActionModal
                isOpen={showActionModal}
                onClose={() => setShowActionModal(false)}
                onTakePhoto={openCamera}
                onHistory={handleHistoryClick}
                onUpload={resultOnly?()=>{setShowActionModal(false);fileInput.current?.click();}:undefined}
            />


            {/* 2. Overlying List View */}
            <MobileEvidenceListModal
                isOpen={showEvidenceList}
                onClose={handleClose}
                task={task}
                onSelectImage={(type, index = 0) => {
                    setActiveTab(type as 'before' | 'after');
                    setInitialPreviewIndex(index);
                    setShowHistory(true);
                }}
                onDelete={task.review_summary ? undefined : handleDeleteEvidence}
                readOnly={isReadOnly}
                resultOnly={resultOnly}
                renderThumbnail={renderEvidenceThumbnail}
                extensionAction={extensionActionNode}
            />

            {/* 3. Deepest History Preview */}
            <MobileCrewTaskPreview
                task={task}
                isOpen={showHistory}
                onClose={() => setShowHistory(false)}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                initialIndex={initialPreviewIndex}
                onDelete={handleDeleteEvidence}
                readOnly={isReadOnly}
                resultOnly={resultOnly}
                renderEvidence={renderEvidencePreview}
                onDownloadEvidence={onDownloadEvidence}
            />

            {/* Upload Error Modal (Crew) */}
            {uploadErrorState && createPortal(
                <div
                    role="alertdialog"
                    aria-modal="true"
                    aria-label="Unggah Bukti Gagal"
                    className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
                >
                    <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
                        <div className="flex items-start justify-between gap-3">
                            <h3 className="text-base font-black text-red-700">Unggah Bukti Gagal</h3>
                            <button
                                type="button"
                                onClick={() => setUploadErrorState(null)}
                                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
                                aria-label="Tutup"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <pre className="mt-3 whitespace-pre-wrap break-words rounded-2xl border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed text-gray-700">
                            {uploadErrorState.text}
                        </pre>
                        {uploadErrorState.isDeadline && canRequestExtension && (
                            <p className="mt-2.5 text-[11px] leading-relaxed text-amber-700">
                                Terkendala selisih jam server? Screenshot pesan ini lalu ajukan perpanjangan tenggat ke supervisor.
                            </p>
                        )}
                        <div className="mt-4 flex flex-col gap-2">
                            {uploadErrorState.isDeadline && canRequestExtension && (
                                <button
                                    type="button"
                                    onClick={() => openExtensionModal(uploadErrorState.context)}
                                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-3 text-xs font-black text-white shadow-sm hover:bg-amber-600"
                                >
                                    <Clock3 size={15} />
                                    Ajukan Perpanjang Tenggat
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setUploadErrorState(null)}
                                className="w-full rounded-2xl bg-gray-100 py-3 text-xs font-bold text-gray-700 hover:bg-gray-200"
                            >
                                Oke
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Deadline Extension Request Modal */}
            <TaskDeadlineExtensionRequestModal
                open={showExtensionModal}
                task={task}
                errorContext={extensionErrorContext}
                onClose={() => setShowExtensionModal(false)}
                onSuccess={(updatedTask) => {
                    setShowExtensionModal(false);
                    setUploadErrorState(null);
                    onTaskUpdated?.(updatedTask);
                }}
            />
        </>
    );
}

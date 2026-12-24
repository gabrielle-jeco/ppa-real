import React, { useEffect, useState } from 'react';
import { X, Calendar, User, ChevronLeft, ChevronRight, Maximize2, RotateCw } from 'lucide-react';
import TaskStartStatus from '../general/TaskStartStatus';
import EvidenceLightboxModal from '../general/EvidenceLightboxModal';
import { formatTaskTitleWithArea } from '../utils/taskDisplay';

export interface MobileEvidencePreviewControls {
    rotation: number;
    lightboxOpen: boolean;
    onOpenLightbox: () => void;
    onCloseLightbox: () => void;
}

interface MobileCrewTaskPreviewProps {
    task: any;
    isOpen: boolean;
    onClose: () => void;
    activeTab: 'before' | 'after';
    onTabChange: (tab: 'before' | 'after') => void;
    initialIndex?: number;
    onDelete?: (evidenceId: number) => void;
    readOnly?: boolean;
    resultOnly?: boolean;
    renderEvidence?: (evidence: any, controls?: MobileEvidencePreviewControls) => React.ReactNode;
    onDownloadEvidence?: (evidence: any) => void;
}

export default function MobileCrewTaskPreview({
    task,
    isOpen,
    onClose,
    activeTab,
    onTabChange,
    initialIndex = 0,
    readOnly = false,
    resultOnly = false,
    renderEvidence,
    onDownloadEvidence
}: MobileCrewTaskPreviewProps) {
    const [animateIn, setAnimateIn] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [rotation, setRotation] = useState(0);
    const [lightboxOpen, setLightboxOpen] = useState(false);

    useEffect(() => {
        const frame = window.requestAnimationFrame(() => {
            setAnimateIn(isOpen);
            if (isOpen) {
                setSelectedIndex(initialIndex);
                setRotation(0);
            } else {
                setLightboxOpen(false);
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [isOpen, initialIndex]);

    useEffect(() => {
        const frame = window.requestAnimationFrame(() => {
            setRotation(0);
        });
        return () => window.cancelAnimationFrame(frame);
    }, [activeTab, selectedIndex]);

    const handleClose = () => {
        setLightboxOpen(false);
        setAnimateIn(false);
        setTimeout(onClose, 300);
    };

    const getFullUrl = (url?: string | null) => {
        if (!url) return null;
        return url.startsWith('http') || url.startsWith('blob:') || url.startsWith('/storage/') ? url : `/storage/${url}`;
    };

    const currentEvidences = (task?.evidences || []).filter((e: any) => resultOnly || e.type === activeTab);

    if (!isOpen && !animateIn) return null;
    const safeIndex = selectedIndex >= currentEvidences.length ? Math.max(0, currentEvidences.length - 1) : selectedIndex;
    const currentEvidence = currentEvidences[safeIndex];
    const currentImage = currentEvidence ? getFullUrl(currentEvidence.file_path) : null;
    const isImageFile = Boolean(currentEvidence?.file_path) && !/\.xlsx$/i.test(currentEvidence?.file_path || '');

    return (
        <div role="dialog" aria-modal="true" aria-label="Preview Bukti" className={`fixed inset-0 z-[10000] flex items-center justify-center p-4 transition-colors duration-300 ${animateIn ? 'bg-black/90 backdrop-blur-sm' : 'bg-black/0 pointer-events-none'}`}>
            <div className={`bg-white w-full max-w-sm rounded-[30px] overflow-hidden shadow-2xl relative transition-all duration-300 ease-out transform ${animateIn ? 'scale-100 opacity-100 translate-y-0' : 'scale-95 opacity-0 translate-y-5'}`}>
                {/* Header Image Area */}
                <div className="relative w-full aspect-[3/4] bg-gray-900 group">
                    {renderEvidence&&currentEvidence?renderEvidence(currentEvidence, {
                        rotation,
                        lightboxOpen,
                        onOpenLightbox: () => setLightboxOpen(true),
                        onCloseLightbox: () => setLightboxOpen(false),
                    }):currentImage ? (
                        <img
                            src={currentImage}
                            alt={activeTab}
                            onClick={isImageFile ? () => setLightboxOpen(true) : undefined}
                            className={`w-full h-full object-contain transition-transform duration-200 ${isImageFile ? 'cursor-zoom-in' : ''}`}
                            style={{ transform: `rotate(${rotation}deg)` }}
                        />
                    ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500 bg-gray-100">
                            <span className="text-4xl mb-4">📷</span>
                            <p className="text-sm font-medium">{resultOnly ? 'Belum Ada Bukti' : 'Belum Ada Foto'}</p>
                        </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60 pointer-events-none"></div>

                    {/* Top Bar */}
                    <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-start z-10">
                        <button aria-label="Tutup preview bukti" onClick={handleClose} className="bg-black/20 hover:bg-black/40 backdrop-blur-md text-white p-2 rounded-full transition">
                            <X size={20} />
                        </button>
                        <div className="flex items-center gap-2">
                            {isImageFile && (
                                <>
                                    <button
                                        type="button"
                                        aria-label="Putar foto 90 derajat"
                                        title="Putar foto 90°"
                                        onClick={() => setRotation((prev) => (prev + 90) % 360)}
                                        className="bg-black/30 hover:bg-black/50 backdrop-blur-md text-white p-2 rounded-full transition shadow-sm"
                                    >
                                        <RotateCw size={16} />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Perbesar foto"
                                        title="Perbesar foto"
                                        onClick={() => setLightboxOpen(true)}
                                        className="bg-black/30 hover:bg-black/50 backdrop-blur-md text-white p-2 rounded-full transition shadow-sm"
                                    >
                                        <Maximize2 size={16} />
                                    </button>
                                </>
                            )}
                            <span className={`px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-wider text-white shadow-lg backdrop-blur-md ${readOnly ? 'bg-gray-500/80' : (task.status === 'approved' ? 'bg-green-500/80' : 'bg-blue-500/80')}`}>
                                {readOnly ? 'BACA SAJA' : (task.status === 'approved' ? 'DISETUJUI' : task.status)}
                            </span>
                        </div>
                    </div>

                    {/* Navigation Arrows for Multiple Images within Tab */}
                    {currentEvidences.length > 1 && (
                        <div className="absolute top-1/2 left-0 right-0 flex justify-between px-2 -translate-y-1/2 z-20">
                            <button
                                onClick={() => setSelectedIndex(prev => Math.max(0, prev - 1))}
                                disabled={safeIndex === 0}
                                className="p-2 rounded-full backdrop-blur-md transition bg-black/30 hover:bg-black/50 text-white disabled:opacity-30"
                            >
                                <ChevronLeft size={24} />
                            </button>
                            <button
                                onClick={() => setSelectedIndex(prev => Math.min(currentEvidences.length - 1, prev + 1))}
                                disabled={safeIndex === currentEvidences.length - 1}
                                className="p-2 rounded-full backdrop-blur-md transition bg-black/30 hover:bg-black/50 text-white disabled:opacity-30"
                            >
                                <ChevronRight size={24} />
                            </button>
                        </div>
                    )}

                    {/* Indicator Dots */}
                    {currentEvidences.length > 1 && (
                        <div className="absolute bottom-[90px] left-0 right-0 flex justify-center gap-1.5 z-20">
                            {currentEvidences.map((_: any, idx: number) => (
                                <div key={idx} className={`h-1.5 rounded-full transition-all ${idx === safeIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`}></div>
                            ))}
                        </div>
                    )}

                    {/* Bottom Info on Image */}
                    <div className="absolute bottom-0 left-0 right-0 p-6 text-white z-10">
                        <h2 className="text-xl font-bold leading-tight mb-1">{formatTaskTitleWithArea(task)}</h2>
                        <TaskStartStatus
                            task={task}
                            scheduleClassName="text-xs text-white/80 mb-0.5"
                            statusClassName="text-xs text-amber-300 font-bold mb-1"
                        />
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 text-white/80 text-xs">
                                <span className="flex items-center gap-1">
                                    <Calendar size={12} />
                                    {currentEvidence?.created_at || task.due_at
                                        ? new Date(currentEvidence?.created_at || task.due_at).toLocaleString('id-ID')
                                        : '-'}
                                </span>
                                <span className="flex items-center gap-1">
                                    <User size={12} />
                                    {resultOnly?'Unggahan Supervisor':'Unggahan Crew'}
                                </span>
                            </div>
                            {/* Tab Switcher Button (Small) */}
                            {!resultOnly&&<button
                                onClick={() => {
                                    setSelectedIndex(0);
                                    onTabChange(activeTab === 'before' ? 'after' : 'before');
                                }}
                                className="bg-white/20 text-xs px-2 py-1 rounded-full hover:bg-white/30 transition">
                                Ke {activeTab === 'before' ? 'Sesudah' : 'Sebelum'}
                            </button>}
                        </div>
                    </div>
                </div>

                {/* Footer - Matching Supervisor Actions */}
                <div className="p-5 bg-white flex items-center justify-between gap-4">
                    {currentEvidence ? (
                        <div className="flex-1">
                            <p className="text-xs text-gray-500 mb-1">Bukti {resultOnly ? 'Hasil' : activeTab === 'before' ? 'Sebelum Bekerja' : 'Sesudah Bekerja'} {currentEvidences.length > 1 ? `(${safeIndex + 1}/${currentEvidences.length})` : ''}</p>
                            {onDownloadEvidence&&/\.xlsx$/i.test(currentEvidence.file_path)?<button onClick={()=>onDownloadEvidence(currentEvidence)} className="w-full py-3 px-4 rounded-xl bg-blue-600 text-white text-center text-sm font-medium">Unduh XLSX</button>:<div className="py-3 px-4 rounded-xl bg-gray-50 text-gray-400 text-center text-sm font-medium">Bukti hanya dapat dilihat</div>}
                        </div>
                    ) : (
                        <div className="w-full py-3 px-4 rounded-xl bg-gray-50 text-gray-400 text-center text-sm font-medium">
                            {resultOnly ? 'Belum ada bukti untuk bagian ini.' : 'Belum ada foto untuk bagian ini.'}
                        </div>
                    )}
                </div>
            </div>
            {!renderEvidence && (
                <EvidenceLightboxModal
                    src={lightboxOpen && isImageFile ? currentImage : null}
                    alt={activeTab}
                    initialRotation={rotation}
                    onClose={() => setLightboxOpen(false)}
                />
            )}
        </div>
    );
}

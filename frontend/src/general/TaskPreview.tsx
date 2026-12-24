import React, { useState } from 'react';
import { X, ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import EvidenceLightboxModal from './EvidenceLightboxModal';
import TaskStartStatus from './TaskStartStatus';
import { formatTaskTitleWithArea } from '../utils/taskDisplay';

interface TaskPreviewProps {
    task: any;
    onClose: () => void;
    onDeleteProof?: (evidenceId: number) => void;
    readOnly?: boolean;
    resultOnly?: boolean;
    renderEvidence?: (evidence: any) => React.ReactNode;
    renderThumbnail?: (evidence: any) => React.ReactNode;
}

export default function TaskPreview({ task, onClose, resultOnly = false, renderEvidence, renderThumbnail }: TaskPreviewProps) {
    const [activeTab, setActiveTab] = useState<'before' | 'after'>(resultOnly ? 'after' : 'before');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

    if (!task) return null;

    const getFullUrl = (url?: string | null) => {
        if (!url) return null;
        return url.startsWith('http') || url.startsWith('blob:') || url.startsWith('/storage/') ? url : `/storage/${url}`;
    };

    const currentEvidences = (task.evidences || []).filter((e: any) => resultOnly || e.type === activeTab);

    // Ensure index is within bounds if an item is deleted
    const safeIndex = selectedIndex >= currentEvidences.length ? Math.max(0, currentEvidences.length - 1) : selectedIndex;
    const currentEvidence = currentEvidences[safeIndex];
    const currentImage = currentEvidence ? getFullUrl(currentEvidence.file_path) : null;

    return (
        <div className="flex flex-col h-full min-h-0 relative">
            {/* Header */}
            <div className="flex justify-between items-center mb-4">
                <div>
                    <h2 className="font-bold text-gray-800 text-lg">Bukti Tugas</h2>
                    <p className="text-sm text-gray-400">{formatTaskTitleWithArea(task)}</p>
                    <TaskStartStatus
                        task={task}
                        scheduleClassName="text-xs text-gray-400 mt-1"
                        statusClassName="text-xs text-amber-500 font-semibold"
                    />
                    <p className="text-xs text-gray-400 mt-1 min-h-[20px]">
                        Diunggah: {currentEvidence?.created_at ? new Date(currentEvidence.created_at).toLocaleString() : '-'}
                    </p>
                </div>
                <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full transition">
                    <X size={20} className="text-gray-500" />
                </button>
            </div>

            {/* Tabs */}
            {!resultOnly && <div className="flex gap-2 mb-4">
                <button onClick={() => { setActiveTab('before'); setSelectedIndex(0); }} className={`flex-1 py-2 text-sm font-bold rounded-lg transition ${activeTab === 'before' ? 'bg-primary text-white shadow-md' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>Sebelum Bekerja</button>
                <button onClick={() => { setActiveTab('after'); setSelectedIndex(0); }} className={`flex-1 py-2 text-sm font-bold rounded-lg transition ${activeTab === 'after' ? 'bg-primary text-white shadow-md' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>Sesudah Bekerja</button>
            </div>}

            {/* Main Preview (Gray Box) */}
            <div className="flex-1 bg-gray-200 rounded-2xl mb-4 flex items-center justify-center relative overflow-hidden shadow-inner group">
                {renderEvidence && currentEvidence ? renderEvidence(currentEvidence) : currentImage ? (
                    <>
                        <img
                            src={currentImage}
                            alt="Bukti"
                            onClick={() => setLightboxSrc(currentImage)}
                            className="w-full h-full object-contain cursor-zoom-in"
                        />
                        <button
                            type="button"
                            aria-label="Perbesar foto"
                            title="Perbesar foto"
                            onClick={(e) => {
                                e.stopPropagation();
                                setLightboxSrc(currentImage);
                            }}
                            className="absolute top-3 right-3 bg-black/45 hover:bg-black/65 text-white p-2 rounded-full transition opacity-80 group-hover:opacity-100"
                        >
                            <Maximize2 size={16} />
                        </button>
                    </>
                ) : (
                    <div className="flex flex-col items-center justify-center text-gray-400 text-sm">
                        <span className="text-4xl mb-2">📷</span>
                        Belum ada foto.
                    </div>
                )}
                {/* Navigation Arrows for Multiple Images */}
                {currentEvidence && currentEvidences.length > 1 && (
                    <>
                        <button
                            aria-label="Bukti sebelumnya"
                            onClick={(e) => { e.stopPropagation(); setSelectedIndex(prev => Math.max(0, prev - 1)); }}
                            disabled={safeIndex === 0}
                            className="absolute left-2 p-2 bg-black/30 hover:bg-black/50 disabled:opacity-30 text-white rounded-full transition"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <button
                            aria-label="Bukti berikutnya"
                            onClick={(e) => { e.stopPropagation(); setSelectedIndex(prev => Math.min(currentEvidences.length - 1, prev + 1)); }}
                            disabled={safeIndex === currentEvidences.length - 1}
                            className="absolute right-2 p-2 bg-black/30 hover:bg-black/50 disabled:opacity-30 text-white rounded-full transition"
                        >
                            <ChevronRight size={20} />
                        </button>
                        <div className="absolute bottom-3 bg-black/50 px-3 py-1 rounded-full text-white text-xs font-bold shadow items-center gap-1">
                            {safeIndex + 1} / {currentEvidences.length}
                        </div>
                    </>
                )}
            </div>

            {/* Thumbnails Strip */}
            {currentEvidences.length > 1 && (
                <div className="flex gap-2 mb-4 overflow-x-auto pb-2 px-1 snap-x">
                    {currentEvidences.map((evidence: any, idx: number) => (
                        <button
                            key={evidence.id}
                            onClick={() => setSelectedIndex(idx)}
                            className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition snap-center ${idx === safeIndex ? 'border-primary shadow-md opacity-100' : 'border-transparent opacity-60 hover:opacity-100'}`}
                        >
                            {renderThumbnail ? renderThumbnail(evidence) : <img src={getFullUrl(evidence.file_path)!} alt="Thumb" className="w-full h-full object-cover" />}
                        </button>
                    ))}
                </div>
            )}

            <div className="min-h-[52px]"></div>
            <EvidenceLightboxModal
                src={lightboxSrc}
                alt="Bukti tugas"
                onClose={() => setLightboxSrc(null)}
            />
        </div>
    );
}

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface EvidenceLightboxModalProps {
    src: string | null;
    alt?: string;
    initialRotation?: number;
    onClose: () => void;
}

const normalizeRotation = (deg?: number) => ((Math.round(deg ?? 0) % 360) + 360) % 360;

export default function EvidenceLightboxModal({
    src,
    alt = 'Pratinjau bukti',
    initialRotation = 0,
    onClose,
}: EvidenceLightboxModalProps) {
    const [rotation, setRotation] = useState(() => normalizeRotation(initialRotation));
    const [zoom, setZoom] = useState(1);

    useEffect(() => {
        if (!src) return;
        setRotation(normalizeRotation(initialRotation));
        setZoom(1);
    }, [src, initialRotation]);

    useEffect(() => {
        if (!src) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [src, onClose]);

    if (!src) return null;

    const isRotatedSideways = rotation % 180 !== 0;

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau foto bukti"
            className="fixed inset-0 z-[10060] flex flex-col bg-black/90 backdrop-blur-sm"
            onClick={onClose}
        >
            <div className="flex shrink-0 items-center justify-center px-4 pt-4">
                <div
                    className="flex items-center gap-1 rounded-full bg-black/65 px-2 py-1.5 text-white shadow-lg backdrop-blur-md"
                    onClick={(event) => event.stopPropagation()}
                >
                    <button
                        type="button"
                        onClick={() => setRotation((prev) => (prev + 270) % 360)}
                        className="rounded-full p-2 transition hover:bg-white/15"
                        aria-label="Putar kiri 90 derajat"
                        title="Putar kiri 90°"
                    >
                        <RotateCcw size={18} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setRotation((prev) => (prev + 90) % 360)}
                        className="rounded-full p-2 transition hover:bg-white/15"
                        aria-label="Putar kanan 90 derajat"
                        title="Putar kanan 90°"
                    >
                        <RotateCw size={18} />
                    </button>
                    <div className="mx-1 h-5 w-px bg-white/20" />
                    <button
                        type="button"
                        onClick={() => setZoom((prev) => Math.max(1, Number((prev - 0.5).toFixed(2))))}
                        disabled={zoom <= 1}
                        className="rounded-full p-2 transition hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent"
                        aria-label="Perkecil"
                        title="Perkecil"
                    >
                        <ZoomOut size={18} />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setZoom(1);
                            setRotation(0);
                        }}
                        className="min-w-[52px] rounded-full px-2 py-1 text-center text-xs font-bold tabular-nums transition hover:bg-white/15"
                        title="Reset tampilan"
                        aria-label="Reset zoom dan rotasi"
                    >
                        {Math.round(zoom * 100)}%
                    </button>
                    <button
                        type="button"
                        onClick={() => setZoom((prev) => Math.min(3, Number((prev + 0.5).toFixed(2))))}
                        disabled={zoom >= 3}
                        className="rounded-full p-2 transition hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent"
                        aria-label="Perbesar"
                        title="Perbesar"
                    >
                        <ZoomIn size={18} />
                    </button>
                    <div className="mx-1 h-5 w-px bg-white/20" />
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full p-2 transition hover:bg-white/15"
                        aria-label="Tutup pratinjau foto"
                        title="Tutup (Esc)"
                    >
                        <X size={18} />
                    </button>
                </div>
            </div>

            <div className="flex flex-1 w-full items-center justify-center overflow-auto p-4 sm:p-8">
                <img
                    src={src}
                    alt={alt}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => {
                        event.stopPropagation();
                        setZoom((prev) => (prev > 1 ? 1 : 2));
                    }}
                    className={`select-none object-contain transition-transform duration-200 ${
                        isRotatedSideways ? 'max-h-[80vw] max-w-[80vh]' : 'max-h-[84vh] max-w-[92vw]'
                    } ${zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
                    style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                    draggable={false}
                />
            </div>
        </div>,
        document.body
    );
}

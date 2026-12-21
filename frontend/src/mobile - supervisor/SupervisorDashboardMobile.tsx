import React, { useState, useEffect } from 'react';
import { LogOut, CheckSquare, BarChart2, Users, MapPin, ShoppingBasket, Star, Clock3 } from 'lucide-react';
import MobileLayout from './MobileLayout';
import SupervisorDeadlineExtensionModal from '../general/SupervisorDeadlineExtensionModal';
import { formatDisplayNumber } from '../general/numberFormat';
import { logoutSession } from '../utils/authSession';

interface DashboardProps {
    onNavigate: (view: any) => void;
    user?: any;
}

const SupervisorDashboardMobile: React.FC<DashboardProps> = ({ onNavigate, user }) => {
    // onNavigate is a prop we'll use to switch 'pages' in this mobile view (Dashboard -> CrewList)
    const [stats, setStats] = useState<any>(null);
    const [avgCrewProgress, setAvgCrewProgress] = useState(0);
    const [extensionModalOpen, setExtensionModalOpen] = useState(false);
    const [pendingExtensionCount, setPendingExtensionCount] = useState(0);

    const fetchPendingExtensionCount = async () => {
        try {
            const response = await fetch('/api/supervisor/deadline-extension-requests?tab=pending&per_page=1', {
                headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}`, Accept: 'application/json' },
            });
            if (response.ok) {
                const payload = await response.json();
                setPendingExtensionCount(Number(payload.pending_count || 0));
            }
        } catch (error) {
            console.error('Gagal mengambil jumlah pengajuan perpanjang tenggat', error);
        }
    };

    useEffect(() => {
        fetchPendingExtensionCount();
        const fetchStats = async () => {
            try {
                const response = await fetch('/api/supervisor/stats', {
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('auth_token')}` }
                });
                if (response.ok) {
                    const data = await response.json();
                    setStats(data);
                }
            } catch (error) {
                console.error("Gagal mengambil statistik supervisor", error);
            }
        };
        fetchStats();

        // Also fetch crew data for Average Task Progress
        const fetchCrewProgress = async () => {
            try {
                const res = await fetch('/api/supervisor/crews', {
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('auth_token')}` }
                });
                if (res.ok) {
                    const data = await res.json();
                    setAvgCrewProgress(data.location_avg_progress || 0);
                }
            } catch (error) {
                console.error("Gagal mengambil progres crew", error);
            }
        };
        fetchCrewProgress();
    }, []);

    const PROGRESS_PERCENTAGE = avgCrewProgress;
    const YEARLY_SCORE = stats ? stats.my_avg_point : 0;

    const handleLogout = async () => {
        // Direct logout without confirmation on mobile as requested
        await logoutSession();
        window.location.reload();
    };

    const getScoreColor = (score: number) => {
        if (score > 90) return 'text-green-500';
        if (score > 75) return 'text-yellow-400';
        return 'text-red-500';
    };

    return (
        <MobileLayout title="Dasbor" allowScroll={true}>
            {/* 1. Identity Card (Crew Style) */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 relative overflow-hidden mb-6">
                <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 bg-gray-200 rounded-full flex items-center justify-center text-gray-500 text-xl font-bold">
                            {user?.name?.charAt(0) || 'S'}
                        </div>
                        <div>
                            <p className="text-xs text-gray-400">Selamat datang,</p>
                            <h2 className="text-lg font-bold text-gray-800 leading-tight">
                                {user?.name || 'Supervisor'}
                            </h2>
                        </div>
                    </div>
                    {/* Star Rating */}
                    <div className={`flex flex-col items-center ${getScoreColor(YEARLY_SCORE)}`}>
                        <Star fill="currentColor" size={24} />
                        <span className="text-xs font-bold mt-1">{formatDisplayNumber(YEARLY_SCORE, '0')}</span>
                    </div>
                </div>

                {/* Location (Locked) */}
                <div className="bg-gray-100 rounded-xl p-3 flex items-center gap-3 text-gray-500">
                    <MapPin size={18} />
                    <span className="text-sm font-semibold uppercase tracking-wide">
                        {user?.locations?.[0]?.name || 'Lokasi Tidak Diketahui'}
                    </span>
                    <div className="ml-auto bg-gray-200 px-2 py-0.5 rounded text-[10px] font-bold">TERKUNCI</div>
                </div>
            </div>

            {/* 2. Average Task Progress */}
            <div className="mb-8 mt-2">
                <div className="w-full bg-gray-200 rounded-full h-3 mb-2">
                    <div
                        className="bg-gray-400 h-3 rounded-full transition-all duration-500"
                        style={{ width: `${PROGRESS_PERCENTAGE}%` }}
                    ></div>
                </div>
                <p className="text-center text-xs text-gray-500 font-medium">
                    Rata-rata Penyelesaian Tugas : {formatDisplayNumber(PROGRESS_PERCENTAGE, '0')}%
                </p>
            </div>

            {/* 3. Menu Grid */}
            <div className="grid grid-cols-2 gap-4">
                <MenuCard
                    icon={<CheckSquare size={32} className="text-blue-600" />}
                    label="Ceklis"
                    onClick={() => onNavigate('ASSIGNED_TASKS')}
                />
                <MenuCard
                    icon={<BarChart2 size={32} className="text-blue-600" />}
                    label="Laporan"
                    onClick={() => onNavigate('REPORT')}
                />
                <MenuCard
                    icon={<Users size={32} className="text-blue-600" />}
                    label="Karyawan"
                    onClick={() => onNavigate('EMPLOYEE_LIST')}
                />
                <MenuCard
                    icon={<ShoppingBasket size={32} className="text-blue-600" />}
                    label="Kasir"
                    onClick={() => onNavigate('CASHIER')}
                />
            </div>

            <button
                type="button"
                onClick={() => setExtensionModalOpen(true)}
                className="mt-4 flex w-full items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-left transition hover:bg-amber-100 active:scale-[0.99]"
            >
                <span className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-amber-600 shadow-sm">
                        <Clock3 size={20} />
                    </span>
                    <span>
                        <span className="block text-sm font-bold text-amber-900">Perpanjang Tenggat</span>
                        <span className="block text-[11px] text-amber-700">Review pengajuan kendala jam server</span>
                    </span>
                </span>
                {pendingExtensionCount > 0 && (
                    <span className="rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-black text-white">
                        {pendingExtensionCount > 99 ? '99+' : pendingExtensionCount}
                    </span>
                )}
            </button>

            <SupervisorDeadlineExtensionModal
                open={extensionModalOpen}
                onClose={() => setExtensionModalOpen(false)}
                onChanged={() => {
                    void fetchPendingExtensionCount();
                }}
            />

            {/* 4. Logout Button (Bottom) */}
            <button
                onClick={handleLogout}
                className="w-full bg-red-50 p-4 rounded-2xl shadow-sm border border-red-100 flex items-center justify-center gap-2 hover:bg-red-100 transition mt-6 group mb-24"
            >
                <LogOut size={20} className="text-red-500 group-hover:scale-110 transition-transform" />
                <span className="font-bold text-red-600">Keluar</span>
            </button>
        </MobileLayout>
    );
};

const MenuCard = ({ icon, label, onClick }: { icon: React.ReactNode, label: string, onClick: () => void }) => (
    <button
        onClick={onClick}
        className="bg-gray-100 hover:bg-white hover:shadow-md transition-all rounded-3xl p-6 flex flex-col items-center justify-center gap-3 aspect-square border border-transparent hover:border-gray-100"
    >
        <div className="p-0">{icon}</div>
        <span className="text-blue-600 font-bold text-sm tracking-wide">{label}</span>
    </button>
);

export default SupervisorDashboardMobile;

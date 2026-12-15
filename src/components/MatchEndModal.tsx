import React from 'react';
import { Award, LogOut, RotateCcw } from 'lucide-react';
import type { RoomSnapshot } from '../shared/types.ts';

interface MatchEndModalProps {
  snapshot: RoomSnapshot;
  canReset: boolean;
  onRematch: () => void;
  onReturnLobby: () => void;
}

export const MatchEndModal: React.FC<MatchEndModalProps> = ({
  snapshot,
  canReset,
  onRematch,
  onReturnLobby,
}) => {
  if (snapshot.phase !== 'ended') return null;

  const title =
    snapshot.winner === 'A'
      ? 'KRI Garuda Merah Menang'
      : snapshot.winner === 'B'
      ? 'KRI Layar Biru Menang'
      : 'Pertandingan Berakhir Seri';

  const mins = Math.floor(snapshot.matchElapsed / 60);
  const secs = Math.floor(snapshot.matchElapsed % 60);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070E15]/80">
      <div className="w-full max-w-lg bg-[#0B1620] border border-[#D99B38]/45 rounded-lg p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <Award className="w-7 h-7 text-[#D99B38] shrink-0" />
          <div>
            <h2 className="font-display text-2xl font-bold text-[#F4ECDD]">{title}</h2>
            <p className="text-xs text-[#B8C7D2] mt-0.5">
              {snapshot.endReason ?? 'Hasil akhir dicatat serentak untuk seluruh kru dan Director.'}
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 text-xs font-mono-tabular">
          <div className="bg-[#132433] border border-[#E06A62]/30 rounded p-3">
            <div className="text-[#E06A62] font-semibold mb-2">KRI Garuda Merah</div>
            <div className="space-y-1 text-[#D6DFE6]">
              <div>Tembakan Kena: {snapshot.stats.teamACannonHits}</div>
              <div>Air Dipompa: {snapshot.stats.teamAWaterPumped.toFixed(1)} t</div>
              <div>Lubang Ditambal: {snapshot.stats.teamALeaksRepaired}</div>
            </div>
          </div>
          <div className="bg-[#132433] border border-[#5CA2E0]/30 rounded p-3">
            <div className="text-[#5CA2E0] font-semibold mb-2">KRI Layar Biru</div>
            <div className="space-y-1 text-[#D6DFE6]">
              <div>Tembakan Kena: {snapshot.stats.teamBCannonHits}</div>
              <div>Air Dipompa: {snapshot.stats.teamBWaterPumped.toFixed(1)} t</div>
              <div>Lubang Ditambal: {snapshot.stats.teamBLeaksRepaired}</div>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-[#9EB0BE] font-mono-tabular">
          <span>Durasi Duel: {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}</span>
          <span>Tabrakan Lambung: {snapshot.stats.rammingCollisions}</span>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onReturnLobby}
            className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#C2D0DA] bg-[#132433] border border-[#D6C6AC]/20 rounded hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Kembali ke Lobi
          </button>
          {canReset && (
            <button
              type="button"
              onClick={onRematch}
              className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#0B1620] bg-[#D99B38] hover:bg-[#E7AD4B] rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Tanding Ulang
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

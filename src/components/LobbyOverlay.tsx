import React, { useEffect, useState } from 'react';
import { Anchor, Compass, Eye, Ship, Users, Volume2, VolumeX } from 'lucide-react';
import { TEAM_A_ARCHETYPES, TEAM_B_ARCHETYPES } from '../shared/types.ts';
import type { RoomSummary, TeamId } from '../shared/types.ts';
import type { JoinParams } from '../game/networkClient.ts';

interface LobbyOverlayProps {
  onJoin: (params: JoinParams) => void;
  muted: boolean;
  onToggleMute: () => void;
  connectionError: string | null;
}

type LobbyTab = 'match' | 'practice' | 'director';

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  onJoin,
  muted,
  onToggleMute,
  connectionError,
}) => {
  const [tab, setTab] = useState<LobbyTab>(window.OAK_SOLO ? 'practice' : 'match');
  const [playerName, setPlayerName] = useState('Kapten');
  const [roomId, setRoomId] = useState('DUEL-01');
  const [host,setHost] = useState(true);
  const [team, setTeam] = useState<TeamId>('A');
  const [slotIndex, setSlotIndex] = useState<number>(0);
  const [activeRooms, setActiveRooms] = useState<RoomSummary[]>([]);

  useEffect(() => {
    if (window.OAK_SOLO) return;
    let alive = true;
    const fetchRooms = async () => {
      try {
        const res = await fetch('/api/rooms');
        if (!res.ok) return;
        const data = (await res.json()) as { rooms?: RoomSummary[] };
        if (alive && Array.isArray(data.rooms)) {
          setActiveRooms(data.rooms);
        }
      } catch {
        // Ignore transient network poll error
      }
    };
    void fetchRooms();
    const timer = window.setInterval(fetchRooms, 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const selectedRoom=activeRooms.find(r=>r.roomId===(roomId.trim()||'DUEL-01'));
  const seats=selectedRoom?.occupied ?? {A:[],B:[]};
  const archetypes = tab === 'practice' || team === 'A' ? TEAM_A_ARCHETYPES : TEAM_B_ARCHETYPES;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = playerName.trim() || 'Pelaut';
    if (tab === 'practice') {
      const practiceRoom = `LATIHAN-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()}`;
      onJoin({
        roomId: practiceRoom,
        mode: 'practice',
        role: 'crew',
        team: 'A',
        slotIndex,
        playerName: cleanName,
      });
      return;
    }

    if (tab === 'director') {
      onJoin({
        roomId: roomId.trim() || 'DUEL-01',
        mode: 'match',
        role: 'director', host,
        playerName: cleanName,
      });
      return;
    }

    onJoin({
      roomId: roomId.trim() || 'DUEL-01',
      mode: 'match',
      role: 'crew',
      team,
      slotIndex,
      playerName: cleanName,
    });
  };

  return (
    <div className="oak-lobby fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-5 md:p-7">
      {/* Top Minimal Brand Header (leaves center 3D stern & 4 sailors completely open!) */}
      <header className="flex items-start justify-between gap-6">
        <div className="pointer-events-auto">
          <h1 className="font-display text-3xl md:text-4xl font-bold tracking-[0.08em] text-[#F4ECDD] drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]">
            IRON &amp; OAK
          </h1>
          <p className="mt-1 text-xs md:text-sm text-[#D6C6AC] tracking-wide drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
            {window.OAK_SOLO ? 'Latihan solo · Duel dan pilihan tim tersedia di versi LAN' : 'Duel LAN · 1–4 pemain per kapal · Director'}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#F1EBE0] bg-[#0B1620]/90 border border-[#D6C6AC]/20 rounded-md hover:border-[#D99B38]/60 transition-colors cursor-pointer"
          aria-label={muted ? 'Nyalakan Suara' : 'Matikan Suara'}
        >
          {muted ? <VolumeX className="w-4 h-4 text-[#9EB0BE]" /> : <Volume2 className="w-4 h-4 text-[#D99B38]" />}
          <span className="whitespace-nowrap">{muted ? 'Suara Mati' : 'Audio Laut'}</span>
        </button>
      </header>

      {/* Compact Bottom Control Panel — keeps the 4 sailors & ocean horizon clear above */}
      <div className="w-full max-w-4xl mx-auto pointer-events-auto">
        <form
          onSubmit={handleSubmit}
          className="bg-[#0B1620]/92 border border-[#D6C6AC]/22 rounded-lg p-5 shadow-2xl"
        >
          {/* Mode Segmented Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D6C6AC]/14">
            <div className="inline-flex items-center gap-1 p-1 bg-[#132433] rounded-md">
              <button
                type="button"
                hidden={window.OAK_SOLO}
                onClick={() => setTab('match')}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'match'
                    ? 'bg-[#D99B38] text-[#0B1620]'
                    : 'text-[#C2D0DA] hover:text-[#F1EBE0]'
                }`}
              >
                <Ship className="w-3.5 h-3.5" />
                Pertandingan Duel
              </button>
              <button
                type="button"
                onClick={() => setTab('practice')}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'practice'
                    ? 'bg-[#D99B38] text-[#0B1620]'
                    : 'text-[#C2D0DA] hover:text-[#F1EBE0]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                Mode Latihan
              </button>
              <button
                type="button"
                hidden={window.OAK_SOLO}
                onClick={() => setTab('director')}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'director'
                    ? 'bg-[#D99B38] text-[#0B1620]'
                    : 'text-[#C2D0DA] hover:text-[#F1EBE0]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Director
              </button>
            </div>

            <div className="text-xs text-[#9EB0BE] hidden sm:flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-[#D99B38]" />
              <span>{tab === 'director' ? '9 kamera · Admin mengatur cuaca dan duel' : tab === 'practice' ? 'Hanya awak yang kamu kendalikan' : 'Jelajahi kapal sambil menunggu kedua tim'}</span>
            </div>
          </div>

          {connectionError && (
            <div className="mt-3 px-3 py-2 text-xs text-[#F8B4AE] bg-[#4A1C19]/80 border border-[#C44137]/40 rounded">
              {connectionError}
            </div>
          )}

          {/* Form Grid */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            {/* Player Name */}
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#B8C7D2] mb-1.5">
                Nama Panggilan
              </label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={18}
                placeholder="Nama pelaut..."
                className="w-full px-3 py-2 text-sm bg-[#132433] text-[#F1EBE0] border border-[#D6C6AC]/20 rounded focus:outline-none focus:border-[#D99B38]"
              />
            </div>

            {/* Room Code (Match & Director only) */}
            {tab !== 'practice' ? (
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#B8C7D2] mb-1.5">
                  {window.OAK_SOLO ? 'Mode lokal' : 'Kode Ruang LAN'}
                </label>
                <input
                  type="text"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                  maxLength={16}
                  placeholder="DUEL-01"
                  className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#132433] text-[#F1EBE0] border border-[#D6C6AC]/20 rounded focus:outline-none focus:border-[#D99B38]"
                />
              </div>
            ) : (
              <div className="md:col-span-3">
                <div className="text-xs font-medium text-[#B8C7D2] mb-1.5">Ruang Latihan Privat</div>
                <div className="px-3 py-2 text-xs text-[#9EB0BE] bg-[#132433] border border-[#D6C6AC]/12 rounded">
                  Terisolasi · Ganti kru 1–4 &amp; uji bocor
                </div>
              </div>
            )}

            {/* Team Selector (Match Crew only) */}
            {tab === 'match' && (
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#B8C7D2] mb-1.5">
                  Pilih Kapal &amp; Tim
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTeam('A')}
                    className={`px-2.5 py-2 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      team === 'A'
                        ? 'bg-[#A82D26] border-[#E06A62] text-white'
                        : 'bg-[#132433] border-[#D6C6AC]/16 text-[#B8C7D2] hover:text-white'
                    }`}
                  >
                    Garuda Merah <span className="block text-[10px] opacity-80">{seats.A.length}/4</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeam('B')}
                    className={`px-2.5 py-2 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      team === 'B'
                        ? 'bg-[#1F5A91] border-[#5CA2E0] text-white'
                        : 'bg-[#132433] border-[#D6C6AC]/16 text-[#B8C7D2] hover:text-white'
                    }`}
                  >
                    Layar Biru <span className="block text-[10px] opacity-80">{seats.B.length}/4</span>
                  </button>
                </div>
              </div>
            )}

            {tab === 'director' && (
              <div className="md:col-span-3">
                <div className="text-xs font-medium text-[#B8C7D2] mb-1.5">Peran Director</div>
                <div className="grid grid-cols-2 gap-1">
                  {['Admin','Tonton'].map((v,i)=><button type="button" key={v} onClick={()=>setHost(i===0)}
                    className={'rounded py-2 text-xs '+(host===(i===0)?'bg-amber-400 text-slate-950':'bg-slate-800')}>{v}</button>)}
                </div>
              </div>
            )}

            {tab === 'practice' && (
              <div className="md:col-span-3">
                <div className="text-xs font-medium text-[#B8C7D2] mb-1.5">Uji Dek &amp; Stasiun</div>
                <div className="px-3 py-2 text-xs text-[#9EB0BE] bg-[#132433] border border-[#D6C6AC]/12 rounded">
                  Kemudi, layar, pompa, meriam &amp; papan
                </div>
              </div>
            )}

            {/* Primary Action Button */}
            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-[#0B1620] bg-[#D99B38] hover:bg-[#E7AD4B] rounded transition-colors cursor-pointer whitespace-nowrap"
              >
                <Anchor className="w-4 h-4" />
                {tab === 'director'
                  ? (host ? 'Buat Ruang' : 'Tonton Duel')
                  : tab === 'practice'
                  ? 'Mulai Latihan'
                  : 'Masuk ke Geladak'}
              </button>
            </div>
          </div>

          {tab==='director' && <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-300">
            {activeRooms.map(room=><button key={room.roomId} type="button" className="rounded bg-slate-800 px-2 py-1" onClick={()=>{setRoomId(room.roomId);setHost(!room.hasAdmin)}}>
              {room.roomId} · {room.players}/8 · {room.hasAdmin?'Tonton':'Admin tersedia'}
            </button>)}
          </div>}
          {/* Crew Archetype Selection Row (for Crew Match & Practice) */}
          {tab !== 'director' && (
            <div className="mt-4 pt-3 border-t border-[#D6C6AC]/12 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#9EB0BE] mr-1">Awak Awal:</span>
                {archetypes.map((a) => (
                  <button
                    key={a.slotIndex}
                    type="button"
                    onClick={() => setSlotIndex(a.slotIndex)}
                    className={`px-3 py-1.5 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      slotIndex === a.slotIndex
                        ? 'bg-[#1D3549] border-[#D99B38] text-[#F4ECDD] font-semibold'
                        : 'bg-[#10202D] border-[#D6C6AC]/14 text-[#A9BAC7] hover:text-[#F1EBE0]'
                    }`}
                  >
                    {a.name} · {a.roleTitle}{tab==='match'&&seats[team].includes(a.slotIndex)?' · Terisi':''}
                  </button>
                ))}
              </div>

              {tab === 'match' && activeRooms.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-[#9EB0BE]">
                  <span>Ruang aktif:</span>
                  {activeRooms.slice(0, 3).map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => setRoomId(r.roomId)}
                      className="font-mono-tabular text-[#D99B38] hover:underline cursor-pointer"
                    >
                      {r.roomId} ({r.players})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab==='match'&&<div className="text-xs text-amber-200 mt-2" role="status">
            {seats.A.length+seats.B.length===8?'Kedua kapal penuh. Kamu akan masuk sebagai penonton.':
              seats[team].length===4?'Tim penuh. Kamu akan dipindahkan ke '+(team==='A'?'Layar Biru.':'Garuda Merah.'):
              seats[team].includes(slotIndex)?'Awak terisi. Kamu akan mendapat awak kosong di tim yang sama.':null}
          </div>}
          {/* Concise Control Guide Footer */}
          <div className="mt-3 pt-2.5 border-t border-[#D6C6AC]/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8FA2B2]">
            <span>WASD Gerak · Shift Lari · Spasi Lompat/Aksi · Seret/Klik untuk Melihat</span>
            <span>E Pegang/Lepas Stasiun · Q Pesan Tim · H Lipat Panel</span>
          </div>
        </form>
      </div>
    </div>
  );
};

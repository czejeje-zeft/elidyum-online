import {cargo,beside,byFlag} from '../shared/boarding';
import { DamageGuide } from './DamageGuide';
import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Eye,
  LogOut,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { QUICK_COMMS_ID, TEAM_A_ARCHETYPES } from '../shared/types.ts';
import type {
  DirectorCameraMode,
  RoomSnapshot,
  ShipId,
  TeamId,
  WeatherMode,
} from '../shared/types.ts';
import type { InteractionPrompt } from '../game/worldController.ts';

import {views} from '../game/director';
interface GameHudProps {
  admin:boolean;
  onReview:()=>void;
  passName?:string;
  onBrawl:(m:'strike'|'guard')=>void;
  onPass:()=>void;
  onClean:()=>void;
  onZoom:(n:number)=>void;
  onMove:(k:string,active:boolean)=>void;
  onResetCamera:()=>void;
  snapshot: RoomSnapshot;
  role: 'crew' | 'director';
  myCrewId: string | null;
  myTeam: TeamId | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  pointerLocked: boolean;
  interactionPrompt: InteractionPrompt | null;
  commsOpen: boolean;
  onToggleComms: () => void;
  onSendQuickComm: (index: number) => void;
  // Practice controls
  practiceInspectCamera: boolean;
  onTogglePracticeInspect: () => void;
  onSwitchPracticeCrew: (slotIndex: number) => void;
  onPracticeAction: (action: 'tour' | 'board' | 'toggle_roll' | 'spawn_leak' | 'reset_ship' | 'cycle_weather') => void;
  // Director controls
  directorCameraMode: DirectorCameraMode;
  onSetDirectorCameraMode: (mode: DirectorCameraMode) => void;
  directorFocusCrewId: string;
  onSetDirectorFocusCrew: (crewId: string) => void;
  directorBilgeShip: ShipId;
  onSetDirectorBilgeShip: (shipId: ShipId) => void;
  onDirectorAction: (action: 'set_weather' | 'reset_match' | 'start_match', weather?: WeatherMode) => void;
  // General & Touch
  dockCollapsed: boolean;
  onToggleDock: () => void;
  audioReady:boolean;
  onTestAudio:()=>void;
  studio:React.ReactNode;
  muted: boolean;
  onToggleMute: () => void;
  onLeave: () => void;
  onInteractClick: () => void;
  onActionPulse: () => void;
  onHold: (active:boolean) => void;
  onReleaseStation: () => void;
  touchMode: boolean;
  onToggleTouchMode: () => void;
  onTouchMoveChange: (fwd: number, right: number) => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function weatherLabel(mode: WeatherMode, stormIntensity: number): string {
  if (mode === 'clear') return 'Cerah';
  if (mode === 'overcast') return 'Mendung';
  if (mode === 'storm') return 'Badai Berkabut';
  if (stormIntensity < 0.3) return 'Dinamis · Cerah';
  if (stormIntensity < 0.68) return 'Dinamis · Mendung';
  return 'Dinamis · Badai';
}

function sinkStateLabel(state: string): string {
  if (state === 'sunk') return 'Tenggelam';
  if (state === 'sinking') return 'Karang / Tenggelam!';
  if (state === 'critical') return 'Kritis (>45 t)';
  if (state === 'warning') return 'Air Naik';
  return 'Aman';
}

export const GameHud: React.FC<GameHudProps> = ({
  snapshot,
  onReview,passName,onPass,onBrawl,admin,onClean,onZoom,onMove,onResetCamera,
  role,
  myCrewId,
  myTeam,
  connectionStatus,
  pointerLocked,
  interactionPrompt,
  commsOpen,
  onToggleComms,
  onSendQuickComm,
  practiceInspectCamera,
  onTogglePracticeInspect,
  onSwitchPracticeCrew,
  onPracticeAction,
  directorCameraMode,
  onSetDirectorCameraMode,
  directorFocusCrewId,
  onSetDirectorFocusCrew,
  directorBilgeShip,
  onSetDirectorBilgeShip,
  onDirectorAction,
  dockCollapsed,
  onToggleDock,
  studio,muted,audioReady,onTestAudio,
  onToggleMute,
  onLeave,
  onInteractClick,
  onActionPulse, onHold,
  onReleaseStation,
  touchMode,
  onToggleTouchMode,
  onTouchMoveChange,
}) => {
  const [touchPadActive, setTouchPadActive] = useState<{ fwd: number; right: number }>({ fwd: 0, right: 0 });

  const myCrew = role==='crew' && myCrewId ? snapshot.crew.find((c) => c.id === myCrewId) ?? null : null;
  const shipA = snapshot.ships.shipA;
  const shipB = snapshot.ships.shipB;
  const ownShip = myTeam === 'B' ? shipB : shipA;

  const redCount = snapshot.crew.filter(c=>c.team==='A').length;
  const blueCount = snapshot.crew.length - redCount;
  const ready = redCount > 0 && blueCount > 0;
  const waiting = snapshot.phase === 'lobby';
  const [hints,setHints]=useState(true);
  const [manifest,showManifest]=useState(false);
  const bag=ownShip.stores;
  const rival=myCrew&&snapshot.crew.find(c=>c.team!==myCrew.team&&beside(myCrew,c,4)&&!c.down);
  const intruder=snapshot.crew.some(c=>c.location===ownShip.id&&c.team!==ownShip.team&&!c.down);
  const activeLeaksA = shipA.leaks.filter((l) => !l.repaired).length;
  const activeLeaksB = shipB.leaks.filter((l) => !l.repaired).length;

  const windDeg = Math.round(((snapshot.windDirection * 180) / Math.PI + 360) % 360);

  const setVirtualMove = (fwd: number, right: number) => {
    setTouchPadActive({ fwd, right });
    onTouchMoveChange(fwd, right);
  };

  return (
    <div className="oak-hud fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 md:p-4">
      {/* TOP BAR: Compact Unboxed Telemetry Strip (Zero Pill Clutter, Zero Viewport Obstruction) */}
      <div className="flex items-start justify-between gap-3">
        {/* Left: Ship Status Summary */}
        <div className="pointer-events-auto bg-[#0B1620]/88 border border-[#D6C6AC]/18 rounded-md px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 text-[#F4ECDD] font-semibold">
            <span className="font-display tracking-wider">IRON &amp; OAK</span>
            <span className="text-[#8FA2B2]">/</span>
            <span className="font-mono-tabular text-[#D99B38]">{snapshot.roomId}</span>
            <span className="text-[#8FA2B2]">·</span>
            <span className="text-[#B8C7D2]">
              {role === 'director'
                ? (snapshot.mode==='practice'?'Director Latihan':admin?'Admin':'Penonton')
                : snapshot.mode === 'practice'
                ? `Latihan · ${myCrew?.name ?? ''}`
                : `${myCrew?.name ?? ''} (${myTeam === 'B' ? 'Layar Biru' : 'Garuda Merah'})`}
            </span>
          </div>

          {role === 'director' ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular">
              <div className="flex items-center gap-1.5">
                <span className="text-[#E06A62] font-semibold">Merah:</span>
                <span>{shipA.bilgeWater.toFixed(1)} t</span>
                <span className="text-[#8FA2B2]">·</span>
                <span>{activeLeaksA} bocor</span>
                <span className="text-[#8FA2B2]">·</span>
                <span>{shipA.speedKnots.toFixed(1)} kn</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[#5CA2E0] font-semibold">Biru:</span>
                <span>{shipB.bilgeWater.toFixed(1)} t</span>
                <span className="text-[#8FA2B2]">·</span>
                <span>{activeLeaksB} bocor</span>
                <span className="text-[#8FA2B2]">·</span>
                <span>{shipB.speedKnots.toFixed(1)} kn</span>
              </div>
            </div>
          ) : (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular text-[#C2D0DA]">
              <span>
                Bilge:{' '}
                <strong
                  className={
                    ownShip.bilgeWater >= 45
                      ? 'text-[#F07167]'
                      : ownShip.bilgeWater >= 18
                      ? 'text-[#EAB348]'
                      : 'text-[#F1EBE0]'
                  }
                >
                  {ownShip.bilgeWater.toFixed(1)} / 65 t
                </strong>{' '}
                ({sinkStateLabel(ownShip.sinkState)})
              </span>
              <span className="text-[#6F8291]">·</span>
              <span>
                Bocor: <strong className="text-[#F1EBE0]">{myTeam === 'B' ? activeLeaksB : activeLeaksA}</strong> · Papan {ownShip.plankStock}
              </span>
              <span className="text-[#6F8291]">·</span>
              <span>
                Laju: <strong className="text-[#F1EBE0]">{ownShip.speedKnots.toFixed(1)} kn</strong>
              </span>
              <span className="text-[#6F8291]">·</span>
              <span>
                Layar: <strong className="text-[#F1EBE0]">{Math.round(ownShip.sailHeight * 100)}%</strong>
              </span>
              <span className="text-[#6F8291]">·</span>
              <span>
                Kemudi:{' '}
                <strong className="text-[#F1EBE0]">
                  {ownShip.rudderAngle < -0.08
                    ? `Kiri ${Math.round(-ownShip.rudderAngle * 100)}%`
                    : ownShip.rudderAngle > 0.08
                    ? `Kanan ${Math.round(ownShip.rudderAngle * 100)}%`
                    : 'Tengah'}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Right: Wind Compass, Weather & Clock */}
        <div className="pointer-events-auto bg-[#0B1620]/88 border border-[#D6C6AC]/18 rounded-md px-3.5 py-2 text-xs text-right">
          <div className="flex items-center justify-end gap-2.5 font-mono-tabular text-[#F1EBE0]">
            <Compass className="w-3.5 h-3.5 text-[#D99B38]" />
            <span>Angin {windDeg}° · {snapshot.windSpeed.toFixed(1)} m/s</span>
            <span className="text-[#6F8291]">·</span>
            <span>{formatClock(snapshot.matchElapsed)}</span>
          </div>
          <div className="mt-1 text-[11px] text-[#9EB0BE]">
            {weatherLabel(snapshot.weatherMode, snapshot.stormIntensity)}
            {connectionStatus === 'reconnecting' && ' · Menyambung ulang...'}
            {myCrew?.carryingPlank && ' · Membawa Papan Perbaikan'}
            {myCrew?.boardingTargetShip && ' · Boarding Kapal Lawan!'}
          </div>
        </div>
      </div>

      {myCrew && snapshot.phase==='playing' && <>
        <div className="manifest">
          <button aria-expanded={manifest} onClick={()=>showManifest(!manifest)}>
            <b style={{color:myCrew.hp<50?'#ff9a83':'#8de4c6'}}>♥ {myCrew.hp}</b>　Logistik {manifest?'−':'+'}
          </button>
          {manifest&&<section>
            <strong>MUATAN · {cargo(ownShip)} kg</strong>
            {Object.entries({'Papan':ownShip.plankStock,'Obat':bag.medicine,'Minyak':bag.oil,'Mesiu':bag.powder,'Bola meriam':bag.rounds,'Peti cadangan':bag.reserve,'Lentera':formatClock(bag.light)}).map(([name,val])=><div key={name}>{name}<b>{val}</b></div>)}
            <small>Turun lewat palka. Klinik di kiri. Peti dan minyak di ujung lorong.</small>
          </section>}
        </div>
        {myCrew.hit>0&&<div className="fixed inset-0 pointer-events-none" style={{boxShadow:'inset 0 0 85px #ec594da8'}}/>}
        <div className="oak-notices">
          {intruder&&<b>Penyusup di kapal!</b>}
          {bag.soaked>0&&<b>Peti terendam · {Math.ceil(20-bag.soaked)} dtk</b>}
          {myCrew.noticeTime>0&&<span>{myCrew.notice}</span>}
          {myCrew.guard>0&&<span>Bertahan</span>}
          {myCrew.reach>0&&<span>Pukulan</span>}

        </div>
        {(rival||myCrew.boardingTargetShip)&&myCrew.station==='none'&&!myCrew.carryingPlank&&!myCrew.crate&&!myCrew.down&&<div className="oak-fight">
          {rival&&<span>{rival.playerName||rival.name} · {rival.hp} HP</span>}
          <button onClick={()=>onBrawl('strike')}>J · Pukul</button>
          <button onClick={()=>onBrawl('guard')}>K · Tangkis</button>
        </div>}
      </>}
      {[shipA,shipB].map(s=>s.stores.claim>0&&<div className="claim" key={s.id} style={{top:s.id==='shipA'?'24%':'29%'}}>
        {s.team==='A'?'Merah':'Biru'} · {s.stores.claim>=10?'Kemudi direbut':snapshot.crew.some(c=>byFlag(c,s)&&c.team===s.team)?'Dipertahankan':'Perebutan kemudi'} · {Math.floor(s.stores.claim*10)}%
        <div style={{width:s.stores.claim*10+'%'}}/>
      </div>)}
      {waiting && (
        <div className="oak-wait">
          <div role="status">
            <strong>{snapshot.paused ? 'Duel dijeda' : snapshot.countdown != null
              ? 'Duel mulai dalam '+snapshot.countdown+' dtk'
              : !ready ? 'Menunggu kru' : admin ? 'Kedua tim siap' : 'Menunggu admin'}</strong>
            <span>Merah {redCount}/4 · Biru {blueCount}/4</span>
          </div>
          {admin && ready && !snapshot.paused && snapshot.countdown == null &&
            <button type="button" onClick={()=>onDirectorAction('start_match')}>Mulai duel · 10 dtk</button>}
          {!ready && <small>Menunggu tim {!redCount && !blueCount ? 'merah dan biru' : redCount ? 'biru' : 'merah'}</small>}
          {role==='crew' && !snapshot.paused && snapshot.countdown == null &&
            <small>Jelajahi kapal · Stasiun aktif saat duel dimulai</small>}
        </div>
      )}
      {myCrew && myCrew.stamina<99 && <div className="absolute bottom-[33%] left-4 w-32 bg-slate-950/80 p-2 text-xs rounded">
        {myCrew.tired?'Pulihkan napas':'Stamina'} · {Math.round(myCrew.stamina)}%
        <div className="h-1 mt-1 bg-slate-600"><div className="h-full bg-amber-300" style={{width:myCrew.stamina+'%'}}/></div>
      </div>}
      {myCrew && passName && snapshot.phase==='playing' && <button className="absolute top-[31%] left-1/2 -translate-x-1/2 rounded bg-amber-300 px-4 py-2 text-slate-900 text-sm pointer-events-auto" onClick={onPass}>[G] Beri {myCrew.crate?"peti":"papan"} · {passName}</button>}
      {myCrew && !myCrew.crate && snapshot.phase === 'playing' && <DamageGuide crew={myCrew} ship={ownShip}/>}
      {/* CENTER: Subtle Crosshair & Contextual Action Prompt (Crew Only) */}
      {role === 'crew' && snapshot.phase === 'playing' && (
        <div className="oak-prompt flex flex-col items-center justify-center pointer-events-none">
          {!practiceInspectCamera && (
            <div className="fixed top-1/2 left-1/2 -translate-1/2 w-1.5 h-1.5 rounded-full bg-[#F4ECDD]/80 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
          )}

          {hints && interactionPrompt && !practiceInspectCamera && (
            <div className="oak-hint relative pointer-events-none bg-[#0B1620]/90 border border-[#D99B38]/55 rounded-md pl-3 pr-10 py-2 text-center shadow-lg">
              <button type="button" aria-label="Tutup petunjuk" onClick={()=>setHints(false)}
                className="pointer-events-auto absolute top-0 right-0 w-10 h-10 text-xl text-amber-200 rounded-md">×</button>
              <div className="flex items-center justify-center gap-2 text-xs md:text-sm font-semibold text-[#F4ECDD]">
                {!touchMode && <span className="font-mono-tabular text-[#D99B38]">[{interactionPrompt.key}]</span>}
                <span>{interactionPrompt.label}</span>
              </div>
              {interactionPrompt.detail && (
                <div className="mt-0.5 text-[11px] text-[#B8C7D2]">{touchMode ? interactionPrompt.detail.replace('Tekan E untuk lepas','Ketuk Lepas untuk meninggalkan').replace('Tahan F atau tekan E dua kali','Tahan Tambal atau ketuk Aksi dua kali') : interactionPrompt.detail}</div>
              )}
            </div>
          )}

          {hints && !pointerLocked && !touchMode && !practiceInspectCamera && myCrew?.station === 'none' && (
            <div className="mt-2 text-[11px] text-[#D6C6AC]/85 bg-[#0B1620]/75 px-3 py-1 rounded">
              Klik area laut atau seret layar untuk menoleh · Esc lepas kursor
            </div>
          )}
        </div>
      )}

      {/* TEAM-ONLY QUICK COMMS OVERLAY (Press Q — strictly filtered per team on server!) */}
      {role === 'crew' && commsOpen && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-auto bg-[#0B1620]/95 border border-[#D99B38]/45 rounded-lg p-4 w-80 max-w-[90vw] shadow-2xl">
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-[#D6C6AC]/15">
            <span className="text-xs font-semibold text-[#F4ECDD]">
              Pesan Cepat Tim ({myTeam === 'B' ? 'Layar Biru' : 'Garuda Merah'})
            </span>
            <button
              type="button"
              onClick={onToggleComms}
              className="text-xs text-[#9EB0BE] hover:text-white cursor-pointer"
            >
              Tutup [Q]
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {QUICK_COMMS_ID.map((msg, idx) => (
              <button
                key={msg}
                type="button"
                onClick={() => onSendQuickComm(idx)}
                className="flex items-center gap-2.5 px-3 py-2 text-left text-xs text-[#F1EBE0] bg-[#132433] hover:bg-[#1C354A] border border-[#D6C6AC]/12 rounded transition-colors cursor-pointer"
              >
                <span className="font-mono-tabular text-[#D99B38] font-semibold">{idx + 1}</span>
                <span>{msg}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* BOTTOM REGION: Team Messages + Optional Touch Controls + Collapsible Bottom Dock */}
      <div className="flex flex-col gap-2 items-center w-full">
        {/* Recent Team Messages (bottom-left, unobtrusive) */}
        {snapshot.teamMessages.length > 0 && (
          <div className="self-start max-w-sm bg-[#0B1620]/82 border border-[#D6C6AC]/14 rounded px-3 py-2 text-xs space-y-1">
            {snapshot.teamMessages.slice(touchMode ? -1 : -3).map((m) => (
              <div key={m.id} className="leading-snug">
                <span className={m.team === 'A' ? 'text-[#E06A62] font-semibold' : 'text-[#5CA2E0] font-semibold'}>
                  {m.senderName}:
                </span>{' '}
                <span className="text-[#EAE2D4]">{m.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Touch Controls Overlay (for Android/tablet or user toggle) */}
        {role === 'crew' && touchMode && !snapshot.paused && (
          <div className="oak-pad w-full flex items-end justify-between px-2 pb-1 pointer-events-none">
            {/* Virtual Directional Pad */}
            <div className="pointer-events-auto grid grid-cols-3 gap-1.5 w-36">
              <div />
              <button
                type="button"
                onPointerDown={() => setVirtualMove(1, 0)}
                onPointerUp={() => setVirtualMove(0, 0)}
                onPointerCancel={() => setVirtualMove(0, 0)}
                onPointerLeave={() => setVirtualMove(0, 0)}
                className={`h-11 rounded border text-xs font-bold ${
                  touchPadActive.fwd > 0
                    ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38]'
                    : 'bg-[#0B1620]/85 text-[#F1EBE0] border-[#D6C6AC]/25'
                }`}
              >
                W
              </button>
              <div />
              <button
                type="button"
                onPointerDown={() => setVirtualMove(0, -1)}
                onPointerUp={() => setVirtualMove(0, 0)}
                onPointerCancel={() => setVirtualMove(0, 0)}
                onPointerLeave={() => setVirtualMove(0, 0)}
                className={`h-11 rounded border text-xs font-bold ${
                  touchPadActive.right < 0
                    ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38]'
                    : 'bg-[#0B1620]/85 text-[#F1EBE0] border-[#D6C6AC]/25'
                }`}
              >
                A
              </button>
              <button
                type="button"
                onPointerDown={() => setVirtualMove(-1, 0)}
                onPointerUp={() => setVirtualMove(0, 0)}
                onPointerCancel={() => setVirtualMove(0, 0)}
                onPointerLeave={() => setVirtualMove(0, 0)}
                className={`h-11 rounded border text-xs font-bold ${
                  touchPadActive.fwd < 0
                    ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38]'
                    : 'bg-[#0B1620]/85 text-[#F1EBE0] border-[#D6C6AC]/25'
                }`}
              >
                S
              </button>
              <button
                type="button"
                onPointerDown={() => setVirtualMove(0, 1)}
                onPointerUp={() => setVirtualMove(0, 0)}
                onPointerCancel={() => setVirtualMove(0, 0)}
                onPointerLeave={() => setVirtualMove(0, 0)}
                className={`h-11 rounded border text-xs font-bold ${
                  touchPadActive.right > 0
                    ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38]'
                    : 'bg-[#0B1620]/85 text-[#F1EBE0] border-[#D6C6AC]/25'
                }`}
              >
                D
              </button>
            </div>

            {/* Virtual Action Buttons */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={waiting ? onToggleComms : onInteractClick}
                className="h-12 px-4 rounded-md bg-[#D99B38] text-[#0B1620] text-xs font-bold shadow"
              >
                {waiting ? 'Pesan tim' : myCrew?.station === 'none' ? 'Aksi [E]' : 'Lepas'}
              </button>
              <button
                type="button"
                hidden={!!myCrew?.crate||['helm','sail','crows_nest'].includes(myCrew?.station ?? '')}
                onPointerDown={e => {e.currentTarget.setPointerCapture(e.pointerId); onHold(true); onActionPulse()}}
                onPointerUp={() => onHold(false)}
                onLostPointerCapture={() => onHold(false)}
                onPointerCancel={() => onHold(false)}
                className="h-12 px-4 rounded-md bg-[#132433] border border-[#D6C6AC]/30 text-[#F1EBE0] text-xs font-semibold"
              >
                {myCrew?.carryingPlank ? 'Tambal' : myCrew?.station === 'pump' ? 'Pompa' : myCrew?.station.startsWith('cannon_') ? 'Tembak' : 'Lompat'}
              </button>
            </div>
          </div>
        )}

        {/* COLLAPSIBLE BOTTOM CONTROL DOCK (Unified, Zero Mid-Viewport Occlusion) */}
        <div className="pointer-events-auto flex flex-col items-center max-w-[96vw]">
          <div className="oak-quick">
          <button type="button" onClick={onTestAudio} className="oak-audio-test">
            {muted || !audioReady ? 'Aktifkan suara' : 'Tes suara'}
          </button>
          {!hints && role==='crew' && <button type="button" onClick={()=>setHints(true)}>Petunjuk</button>}
          <button
            type="button"
            onClick={onToggleDock}
            className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-[#C2D0DA] bg-[#0B1620]/90 border border-b-0 border-[#D6C6AC]/20 rounded-t-md hover:text-[#F4ECDD] transition-colors cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{touchMode?(dockCollapsed?'Panel':'Lipat'):(dockCollapsed?'Tampilkan Panel [H]':'Lipat Panel [H]')}</span>
          </button>

          </div>
          {!dockCollapsed && (
            <div className="oak-dock bg-[#0B1620]/92 border border-[#D6C6AC]/22 rounded-lg px-3 py-2 flex flex-wrap items-center justify-center gap-2 shadow-xl">
              {snapshot.mode==='practice'&&role==='crew'&&<>
                <button className="oak-test" title="Mulai ulang di bawah dek" onClick={()=>onPracticeAction('tour')}>Tur Interior</button>
                <button className="oak-test" title="Mulai ulang di samping kapal biru" onClick={()=>onPracticeAction('board')}>Latihan Boarding</button>
              </>}
              {snapshot.mode==='practice' && <button onClick={onReview} className="text-xs px-3 py-1.5 rounded bg-amber-300 text-slate-950 font-bold">{role==='director'?'Kembali ke Kru':'Director'}</button>}
              {/* DIRECTOR CONTROLS */}
              {role === 'director' && (
                <>
                  <div className="w-full text-center text-[11px] text-[#cfdfeb]">
                    {directorCameraMode==='crewPOV' ? 'Pandangan langsung pemain' : 'Seret untuk melihat · Pinch / gulir untuk zoom'} · R pusatkan · C tampilan bersih
                  </div>
                  <div className="camera-strip">
                    {views.map(([mode,label],i)=><button key={mode} aria-pressed={directorCameraMode===mode}
                      onClick={()=>onSetDirectorCameraMode(mode)}><small>{i+1}</small> {label}</button>)}
                  </div>
                  <div className="camera-tools">
                    <>
                      <button aria-label="Dekatkan" onClick={()=>onZoom(-140)}>＋</button>
                      <button aria-label="Jauhkan" onClick={()=>onZoom(140)}>−</button>
                    </>
                    <button onClick={onResetCamera}>Pusatkan</button>
                    <button onClick={onClean}>Sembunyikan HUD</button>
                  </div>
                  {directorCameraMode==='free' && <div className="camera-tools">
                    {['W','A','S','D','Q','E'].map((k,i)=><button key={k} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);onMove('Key'+k,true)}} onLostPointerCapture={()=>onMove('Key'+k,false)}>{['Maju','Kiri','Mundur','Kanan','Turun','Naik'][i]} {k}</button>)}
                  </div>}
                  {/* Crew POV Selector when in crewPOV */}
                  {(directorCameraMode === 'crewPOV'||directorCameraMode==='follow') && (
                    <div className="flex items-center gap-1">
                      {!snapshot.crew.length && <span className="text-xs">Belum ada kru · Kamera taktis aktif</span>}
                      {snapshot.crew.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onSetDirectorFocusCrew(c.id)}
                          className={`px-2 py-1 text-[11px] rounded border cursor-pointer whitespace-nowrap ${
                            directorFocusCrewId === c.id
                              ? c.team === 'A'
                                ? 'bg-[#A82D26] border-[#E06A62] text-white font-semibold'
                                : 'bg-[#1F5A91] border-[#5CA2E0] text-white font-semibold'
                              : 'bg-[#132433] border-[#D6C6AC]/16 text-[#B8C7D2] hover:text-white'
                          }`}
                        >
                          {c.team} · {c.playerName} ({c.name}) · {c.location==='sea'?'Laut':c.station==='helm'?'Kemudi':c.station==='pump'?'Pompa':c.station==='sail'?'Layar':c.y<0?'Bilge':c.carryingPlank?'Papan':'Dek'}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Bilge Cutaway Ship Selector */}
                  {(directorCameraMode === 'bilgeCutaway'||directorCameraMode==='hold') && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSetDirectorBilgeShip('shipA')}
                        className={`px-2.5 py-1 text-xs rounded border cursor-pointer whitespace-nowrap ${
                          directorBilgeShip === 'shipA'
                            ? 'bg-[#A82D26] border-[#E06A62] text-white font-semibold'
                            : 'bg-[#132433] border-[#D6C6AC]/16 text-[#B8C7D2]'
                        }`}
                      >
                        Bilge Merah ({shipA.bilgeWater.toFixed(0)} t)
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetDirectorBilgeShip('shipB')}
                        className={`px-2.5 py-1 text-xs rounded border cursor-pointer whitespace-nowrap ${
                          directorBilgeShip === 'shipB'
                            ? 'bg-[#1F5A91] border-[#5CA2E0] text-white font-semibold'
                            : 'bg-[#132433] border-[#D6C6AC]/16 text-[#B8C7D2]'
                        }`}
                      >
                        Bilge Biru ({shipB.bilgeWater.toFixed(0)} t)
                      </button>
                    </div>
                  )}

                  {snapshot.mode==='practice' && <button onClick={()=>onPracticeAction('cycle_weather')} className="text-xs rounded bg-slate-700 p-2">Cuaca</button>}
                  {admin && <>
                  <div className="flex items-center gap-1 bg-[#132433] p-1 rounded">
                    <CloudRain className="w-3.5 h-3.5 text-[#9EB0BE] mx-1" />
                    {(
                      [
                        ['dynamic', 'Dinamis'],
                        ['clear', 'Cerah'],
                        ['overcast', 'Mendung'],
                        ['storm', 'Badai'],
                      ] as Array<[WeatherMode, string]>
                    ).map(([w, label]) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onDirectorAction('set_weather', w)}
                        className={`px-2 py-1 text-[11px] rounded cursor-pointer whitespace-nowrap ${
                          snapshot.weatherMode === w
                            ? 'bg-[#26455E] text-[#F4ECDD] font-semibold'
                            : 'text-[#9EB0BE] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {if(window.confirm('Ulangi duel untuk semua pemain?')) onDirectorAction('reset_match')}}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#132433] border border-[#D6C6AC]/20 rounded text-[#F1EBE0] hover:border-[#D99B38] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Duel
                  </button></>}
                </>
              )}

              {/* PRACTICE MODE ISOLATED CONTROLS (Strictly separated from Match Mode!) */}
              {role === 'crew' && snapshot.mode === 'practice' && (
                <>
                  <div className="flex items-center gap-1 bg-[#132433] p-1 rounded">
                    {TEAM_A_ARCHETYPES
                      .map((c) => (
                        <button
                          key={c.slotIndex}
                          type="button"
                          onClick={() => onSwitchPracticeCrew(c.slotIndex)}
                          className={`px-2.5 py-1 text-xs rounded cursor-pointer whitespace-nowrap ${
                            myCrewId === `A_${c.slotIndex}`
                              ? 'bg-[#D99B38] text-[#0B1620] font-semibold'
                              : 'text-[#C2D0DA] hover:text-white'
                          }`}
                        >
                          {c.slotIndex + 1} · {c.name}
                        </button>
                      ))}
                  </div>

                  <button
                    type="button"
                    onClick={onTogglePracticeInspect}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border cursor-pointer whitespace-nowrap ${
                      practiceInspectCamera
                        ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38] font-semibold'
                        : 'bg-[#132433] text-[#F1EBE0] border-[#D6C6AC]/20'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {practiceInspectCamera ? 'Inspeksi [V]' : 'Mata Kru [V]'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onPracticeAction('toggle_roll')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border cursor-pointer whitespace-nowrap ${
                      snapshot.practiceRollEnabled
                        ? 'bg-[#1E3B52] text-[#F4ECDD] border-[#D6C6AC]/25'
                        : 'bg-[#132433] text-[#9EB0BE] border-[#D6C6AC]/15'
                    }`}
                  >
                    <Waves className="w-3.5 h-3.5" />
                    Oleng: {snapshot.practiceRollEnabled ? 'Aktif' : 'Diam'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onPracticeAction('spawn_leak')}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#4A1C19] border border-[#C44137]/50 rounded text-[#F8D0CC] hover:bg-[#5E2420] cursor-pointer whitespace-nowrap"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Uji Bocor Bilge
                  </button>

                  <button
                    type="button"
                    onClick={() => onPracticeAction('cycle_weather')}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#132433] border border-[#D6C6AC]/20 rounded text-[#F1EBE0] hover:border-[#D99B38] cursor-pointer whitespace-nowrap"
                  >
                    <CloudRain className="w-3.5 h-3.5" />
                    Cuaca
                  </button>

                  <button
                    type="button"
                    onClick={() => onPracticeAction('reset_ship')}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#132433] border border-[#D6C6AC]/20 rounded text-[#F1EBE0] hover:border-[#D99B38] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Kapal
                  </button>
                </>
              )}

              {/* MATCH CREW QUICK CONTROLS */}
              {role === 'crew' && snapshot.mode === 'match' && (
                <>
                  <button
                    type="button"
                    onClick={onToggleComms}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border cursor-pointer whitespace-nowrap ${
                      commsOpen
                        ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38] font-semibold'
                        : 'bg-[#132433] text-[#F1EBE0] border-[#D6C6AC]/20 hover:border-[#D99B38]'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Pesan Tim [Q]
                  </button>

                  {myCrew && myCrew.station !== 'none' && (
                    <button
                      type="button"
                      onClick={onReleaseStation}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#4A1C19] border border-[#C44137]/50 rounded text-[#F8D0CC] hover:bg-[#5E2420] cursor-pointer whitespace-nowrap"
                    >
                      Lepas Stasiun [E]
                    </button>
                  )}

                  <span className="hidden lg:inline text-[11px] text-[#9EB0BE] px-1">
                    WASD Gerak · Shift Lari · Spasi Lompat{!waiting && ' / Aksi · E Interaksi'}
                  </span>
                </>
              )}

              {/* UNIVERSAL UTILITIES: Touch Pad Toggle, Audio, Leave */}
              <div className="flex items-center gap-1.5 pl-1 border-l border-[#D6C6AC]/15">
                {role === 'crew' && (
                  <button
                    type="button"
                    onClick={onToggleTouchMode}
                    className={`p-1.5 rounded border cursor-pointer ${
                      touchMode
                        ? 'bg-[#D99B38] text-[#0B1620] border-[#D99B38]'
                        : 'bg-[#132433] text-[#B8C7D2] border-[#D6C6AC]/16 hover:text-white'
                    }`}
                    title="Kontrol Sentuh"
                    aria-label="Kontrol Sentuh"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                )}

                {studio}
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="p-1.5 rounded bg-[#132433] border border-[#D6C6AC]/16 text-[#B8C7D2] hover:text-white cursor-pointer"
                  title={muted ? 'Nyalakan Audio' : 'Matikan Audio'}
                  aria-label={muted ? 'Nyalakan Audio' : 'Matikan Audio'}
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#D99B38]" />}
                </button>

                <button
                  type="button"
                  onClick={onLeave}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#132433] border border-[#D6C6AC]/16 rounded text-[#C2D0DA] hover:text-white hover:border-[#D6C6AC]/40 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Lobi
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

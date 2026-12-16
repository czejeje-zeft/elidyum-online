/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {plankRecipient} from './shared/crewWork';
import {Studio,preferences,qualities} from './components/Studio';
import {views} from './game/director';
import { GameHud } from './components/GameHud.tsx';
import { LobbyOverlay } from './components/LobbyOverlay.tsx';
import { MatchEndModal } from './components/MatchEndModal.tsx';
import { NetworkClient } from './game/networkClient.ts';
import type { JoinParams, SessionAssignment } from './game/networkClient.ts';
import { SoundEngine } from './game/soundEngine.ts';
import { WorldController, computeInteractionPrompt } from './game/worldController.ts';
import type {
  DirectorCameraMode,
  RoomSnapshot,
  ShipId,
  WeatherMode,
} from './shared/types.ts';

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<WorldController | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const netRef = useRef<NetworkClient | null>(null);

  const [inLobby, setInLobby] = useState(true);
  const [session, setSession] = useState<SessionAssignment | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>('disconnected');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [prefs,changePrefs]=useState(preferences);
  const [metrics,metricsUpdate]=useState({stats:'',theme:'—'});
  const [audioReady,setAudioReady]=useState(false);
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [commsOpen, setCommsOpen] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [touchMode, setTouchMode] = useState<boolean>(() =>
    typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0)
  );

  // Practice & Director local camera preferences
  const [practiceInspectCamera, setPracticeInspectCamera] = useState(false);
  const recipientId=useRef<string|undefined>(undefined);
  const [clean,setClean]=useState(false);
  const [directorCameraMode, setDirectorCameraMode] = useState<DirectorCameraMode>('tactical');
  const [directorFocusCrewId, setDirectorFocusCrewId] = useState<string>('A_0');
  const [directorBilgeShip, setDirectorBilgeShip] = useState<ShipId>('shipA');

  // Mutable input refs so React UI updates never drop movement frames or reset camera yaw/pitch
  const keysRef = useRef<Set<string>>(new Set());
  const touchHold = useRef(false);
  const touchMoveRef = useRef<{ fwd: number; right: number }>({ fwd: 0, right: 0 });
  const lookRef = useRef({ yaw: 0, pitch: -0.06, orbitYaw: 0, orbitPitch: 0.25 });
  const draggingRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const sessionRef = useRef<SessionAssignment | null>(null);
  const inLobbyRef = useRef(true);
  const commsOpenRef = useRef(false);

  sessionRef.current = session;
  inLobbyRef.current = inLobby;
  commsOpenRef.current = commsOpen;

  // 1. Initialize Three.js WorldController + SoundEngine + NetworkClient ONCE
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const sound = new SoundEngine();
    soundRef.current = sound;

    const world = new WorldController(mountEl, sound);
    worldRef.current = world;

    const resume=()=>{if(!document.hidden && !inLobbyRef.current)sound.unlock()};
    window.addEventListener('touchend',resume,{passive:true});
    window.addEventListener('pageshow',resume);
    window.addEventListener('pointerup',resume);
    document.addEventListener('visibilitychange',resume);
    let lastHudUpdate = 0;
    let lastPhase = '';
    let lastMsgCount = -1;

    const net = new NetworkClient({
      onStatus: (st) => setConnectionStatus(st),
      onJoined: (assignment) => {
        setSession(assignment);
        setInLobby(false);
        setConnectionError(null);
      },
      onSnapshot: (snap) => {
        world.setSnapshot(snap);
        const now = performance.now();
        const criticalChange =
          snap.phase !== lastPhase ||
          snap.teamMessages.length !== lastMsgCount;
        if (criticalChange || now - lastHudUpdate >= 80) {
          lastHudUpdate = now;
          lastPhase = snap.phase;
          lastMsgCount = snap.teamMessages.length;
          setSnapshot(snap);
        }
      },
      onError: (msg) => {setConnectionError(msg);setInLobby(true);setSession(null);world.setSnapshot(null)},
    });
    netRef.current = net;
    const meter=window.setInterval(()=>{
      setAudioReady(sound.running);
      if(!inLobbyRef.current)metricsUpdate({stats:[(world.fps||'…')+' FPS',qualities[world.tier],window.OAK_SOLO?'Offline':net.ping===null?'…':net.ping+' ms'].join(' · '),theme:sound.theme});
    },750);

    return () => {
      window.clearInterval(meter);
      window.removeEventListener('touchend',resume);
      window.removeEventListener('pageshow',resume);
      window.removeEventListener('pointerup',resume);
      document.removeEventListener('visibilitychange',resume);
      net.disconnect();
      world.dispose();
      sound.dispose();
      worldRef.current = null;
      soundRef.current = null;
      netRef.current = null;
    };
  }, []);

  useEffect(()=>{worldRef.current?.quality(prefs.quality)},[prefs.quality]);
  useEffect(()=>{
    soundRef.current?.setMix(prefs);
    const rig=worldRef.current?.director;
    if(rig){rig.fov=prefs.fov;rig.cinematic=prefs.cinematic}
    try{localStorage.setItem('oak.studio',JSON.stringify(prefs))}catch{}
  },[prefs]);

  // 2. Sync view options into Three.js WorldController without remounting WebGL
  useEffect(() => {
    worldRef.current?.updateViewOptions({
      inLobby,
      role: session?.role ?? 'crew',
      myCrewId: session?.crewId ?? null,
      practiceInspectCamera,
      directorCameraMode,
      directorFocusCrewId,
      directorBilgeShip,
    });
  }, [
    inLobby,
    session,
    practiceInspectCamera,
    directorCameraMode,
    directorFocusCrewId,
    directorBilgeShip,
  ]);

  const resetCamera = useCallback(()=>{
    lookRef.current.orbitYaw=0;
    lookRef.current.orbitPitch=.25;
    worldRef.current?.director.reset();
    worldRef.current?.updateViewOptions({orbitYawOffset:0,orbitPitchOffset:.25});
  },[]);
  const switchCam = useCallback((mode:DirectorCameraMode)=>{
    resetCamera();setDirectorCameraMode(mode);
  },[resetCamera]);
  useEffect(()=>{
    if(session?.role !== 'director' || !snapshot?.crew.length) return;
    if(!snapshot.crew.some(c=>c.id===directorFocusCrewId)) setDirectorFocusCrewId(snapshot.crew[0].id);
  },[session,snapshot,directorFocusCrewId]);

  // 3. Keyboard, Pointer-Lock & Drag-Look Input Listeners
  useEffect(() => {
    const onPointerLockChange = () => {
      setPointerLocked(Boolean(document.pointerLockElement));
    };

    const onMouseMove = (e: MouseEvent) => {
      if (inLobbyRef.current) return;
      const isLocked = Boolean(document.pointerLockElement);
      if (!isLocked && !draggingRef.current.active) return;

      const dx = isLocked ? e.movementX : e.clientX - draggingRef.current.lastX;
      const dy = isLocked ? e.movementY : e.clientY - draggingRef.current.lastY;
      draggingRef.current.lastX = e.clientX;
      draggingRef.current.lastY = e.clientY;

      if(e.shiftKey && sessionRef.current?.role==='director'){
        worldRef.current?.pan(dx,dy);return;
      }
      const sens = 0.0026;
      if (sessionRef.current?.role === 'director') {
        lookRef.current.orbitYaw = normalizeAngle(lookRef.current.orbitYaw - dx * sens * 1.3);
        lookRef.current.orbitPitch = Math.max(-1.45, Math.min(1.45, lookRef.current.orbitPitch + dy * sens));
      } else {
        lookRef.current.yaw = normalizeAngle(lookRef.current.yaw - dx * sens);
        lookRef.current.pitch = Math.max(-1.18, Math.min(1.18, lookRef.current.pitch - dy * sens));
      }

      worldRef.current?.updateViewOptions({
        localYaw: lookRef.current.yaw,
        localPitch: lookRef.current.pitch,
        orbitYawOffset: lookRef.current.orbitYaw,
        orbitPitchOffset: lookRef.current.orbitPitch,
      });
    };

    const onMouseDown = (e: MouseEvent) => {
      soundRef.current?.unlock();
      if (inLobbyRef.current) return;
      const canvas = worldRef.current?.getCanvasElement();
      if (!canvas || e.target !== canvas) return;

      draggingRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };

      // Request pointer lock cleanly for Crew FPV on desktop
      if (sessionRef.current?.role === 'crew' && !touchMode && !commsOpenRef.current) {
        if (!document.pointerLockElement && canvas.requestPointerLock) {
          try {
            canvas.requestPointerLock()?.catch(() => {});
          } catch {
            // Fallback seamlessly to drag-look if pointer lock is blocked in iframe
          }
        }
      }
    };

    const onMouseUp = () => {
      draggingRef.current.active = false;
    };

    const pair=(list:TouchList)=>{
      const [a,b]=Array.from(list);
      return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,d:Math.max(8,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))};
    };
    let pinch:ReturnType<typeof pair>|null=null;
    let lookFinger: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      soundRef.current?.unlock();
      if (inLobbyRef.current) return;
      const canvas = worldRef.current?.getCanvasElement();
      if(!canvas || e.target!==canvas)return;
      if(sessionRef.current?.role==='director' && e.targetTouches.length>=2){
        pinch=pair(e.targetTouches);return;
      }
      if(lookFinger!==null)return;
      const t = e.changedTouches[0];
      lookFinger = t.identifier;
      draggingRef.current = { active: true, lastX: t.clientX, lastY: t.clientY };
    };

    const onTouchMove = (e: TouchEvent) => {
      if(pinch && sessionRef.current?.role==='director' && e.targetTouches.length>=2 && e.target===worldRef.current?.getCanvasElement()){
        const next=pair(e.targetTouches);
        worldRef.current?.zoomAt(pinch.d/next.d,pinch.x,pinch.y);
        worldRef.current?.pan(next.x-pinch.x,next.y-pinch.y);
        pinch=next;return;
      }
      if (!draggingRef.current.active || e.touches.length === 0) return;
      const t = Array.from(e.changedTouches).find(t => t.identifier === lookFinger);
      if (!t) return;
      const dx = t.clientX - draggingRef.current.lastX;
      const dy = t.clientY - draggingRef.current.lastY;
      draggingRef.current.lastX = t.clientX;
      draggingRef.current.lastY = t.clientY;

      const sens = 0.0042;
      if (sessionRef.current?.role === 'director') {
        lookRef.current.orbitYaw = normalizeAngle(lookRef.current.orbitYaw - dx * sens);
        lookRef.current.orbitPitch = Math.max(-1.45, Math.min(1.45, lookRef.current.orbitPitch + dy * sens));
      } else {
        lookRef.current.yaw = normalizeAngle(lookRef.current.yaw - dx * sens);
        lookRef.current.pitch = Math.max(-1.18, Math.min(1.18, lookRef.current.pitch - dy * sens));
      }
      worldRef.current?.updateViewOptions({
        localYaw: lookRef.current.yaw,
        localPitch: lookRef.current.pitch,
        orbitYawOffset: lookRef.current.orbitYaw,
        orbitPitchOffset: lookRef.current.orbitPitch,
      });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if(pinch && e.target===worldRef.current?.getCanvasElement()){
        pinch=e.targetTouches.length>=2?pair(e.targetTouches):null;
        const t=e.targetTouches[0];
        lookFinger=t?.identifier??null;
        draggingRef.current={active:!!t,lastX:t?.clientX??0,lastY:t?.clientY??0};
        return;
      }
      if (!Array.from(e.changedTouches).some(t => t.identifier === lookFinger)) return;
      lookFinger = null;
      draggingRef.current.active = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore keyboard shortcuts when typing in lobby inputs
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const code = e.code;
      if (e.repeat) { if(code==='Space') e.preventDefault(); return }
      keysRef.current.add(code);

      if (inLobbyRef.current) return;
      soundRef.current?.unlock();

      if(sessionRef.current?.role==='director'){
        worldRef.current?.director.keys.add(code);
        if(/^Digit[1-9]$/.test(code))switchCam(views[Number(code.at(-1))-1][0]);
        if(code==='KeyR')resetCamera();
        if(code==='KeyC')setClean(v=>!v);
        if(code==='Escape')setClean(false);
      }
      if (code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
        return;
      }

      if (sessionRef.current?.role === 'crew') {
        if (code === 'KeyQ') {
          setCommsOpen((prev) => {
            const next = !prev;
            if (next && document.pointerLockElement) {
              document.exitPointerLock();
            }
            return next;
          });
          return;
        }

        // Quick-comm selection 1..6 when comms panel is open
        if (commsOpenRef.current && code.startsWith('Digit')) {
          const idx = Number(code.replace('Digit', '')) - 1;
          if (idx >= 0 && idx < 6) {
            netRef.current?.sendQuickComm(idx);
            setCommsOpen(false);
            return;
          }
        }

        if(code==='KeyJ'||code==='KeyK'){netRef.current?.brawl(code==='KeyJ'?'strike':'guard');return}
        if(code==='KeyG' && recipientId.current){netRef.current?.passPlank(recipientId.current);return}
        if (code === 'KeyE') {
          netRef.current?.sendInteract();
          return;
        }

        if (code === 'Escape') {
          if (commsOpenRef.current) {
            setCommsOpen(false);
          } else {
            netRef.current?.sendReleaseStation();
          }
          return;
        }

        if (code === 'Space') {
          e.preventDefault();
          netRef.current?.sendFireOrPump();
          return;
        }

        // Practice-only shortcuts (strictly isolated from Match mode!)
        if (sessionRef.current.mode === 'practice') {
          if (code === 'KeyV') {
            setPracticeInspectCamera((prev) => !prev);
            return;
          }
          if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4') {
            const slot = Number(code.replace('Digit', '')) - 1;
            netRef.current?.sendSwitchPracticeCrew(slot);
            return;
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      worldRef.current?.director.keys.delete(e.code);
    };

    const wheel=(e:WheelEvent)=>{
      if(sessionRef.current?.role==='director' && e.target===worldRef.current?.getCanvasElement()) worldRef.current?.zoomAt(Math.exp(e.deltaY*.0016*(e.deltaMode?16:1)),e.clientX,e.clientY)
    };
    window.addEventListener('wheel',wheel);
    const onBlur = () => {
      worldRef.current?.director.keys.clear();
      keysRef.current.clear();
      touchMoveRef.current = {fwd:0,right:0};
      touchHold.current = false;
      pinch=null;
      lookFinger = null;
      draggingRef.current.active = false;
    };

    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('wheel',wheel);
    };
  }, [touchMode]);

  // 4. Send 30 Hz authoritative intent packets to server while playing as Crew
  useEffect(() => {
    if (inLobby || !session || session.role !== 'crew') return;

    const timer = window.setInterval(() => {
      const k = keysRef.current;
      const tm = touchMoveRef.current;
      const fwd =
        (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) -
        (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) +
        tm.fwd;
      const right =
        (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) -
        (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) +
        tm.right;

      netRef.current?.sendInput({
        moveForward: Math.max(-1, Math.min(1, fwd)),
        moveRight: Math.max(-1, Math.min(1, right)),
        sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
        jump: k.has('Space') || touchHold.current,
        actionHold: touchHold.current || k.has('Space') || k.has('KeyF'),
        yaw: lookRef.current.yaw,
        pitch: lookRef.current.pitch,
      });
    }, 33);

    return () => window.clearInterval(timer);
  }, [inLobby, session]);

  const handleJoin = useCallback((params: JoinParams) => {
    soundRef.current?.unlock();
    lookRef.current = { yaw: 0, pitch: -0.05, orbitYaw: 0, orbitPitch: 0.25 };
    worldRef.current?.updateViewOptions({localYaw:0, localPitch:-0.05, orbitYawOffset:0, orbitPitchOffset:0.25});
    switchCam('tactical');setClean(false);
    setDockCollapsed(params.role!=='director' && (window.innerHeight < 550 || window.innerWidth < 700));
    setPracticeInspectCamera(false);
    setCommsOpen(false);
    setConnectionError(null);
    netRef.current?.connectAndJoin(params);
  }, []);

  const handleLeave = useCallback(() => {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    keysRef.current.clear();
    touchMoveRef.current = {fwd:0,right:0};
    touchHold.current = false;
    netRef.current?.disconnect();
    worldRef.current?.setSnapshot(null);
    setSnapshot(null);
    setSession(null);
    setInLobby(true);
    setCommsOpen(false);
  }, []);

  const handleToggleMute = useCallback(() => {
    soundRef.current?.unlock();
    setMuted((prev) => {
      const next = !prev;
      soundRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleSendQuickComm = useCallback((index: number) => {
    netRef.current?.sendQuickComm(index);
    setCommsOpen(false);
  }, []);

  const handleDirectorAction = useCallback(
    (action: 'set_weather' | 'reset_match' | 'start_match', weather?: WeatherMode) => {
      netRef.current?.sendDirectorAction(action, weather);
    },
    []
  );

  const localCrew=snapshot?.crew.find(c=>c.id===session?.crewId);
  const recipient=localCrew&&snapshot?plankRecipient(localCrew,snapshot.crew):undefined;
  recipientId.current=recipient?.id;
  const toggleReview=()=>{
    if(!session || session.mode!=='practice')return;
    if(document.pointerLockElement)document.exitPointerLock();
    keysRef.current.clear();touchHold.current=false;touchMoveRef.current={fwd:0,right:0};
    netRef.current?.sendInput({moveForward:0,moveRight:0,jump:false,sprint:false,actionHold:false,yaw:lookRef.current.yaw,pitch:lookRef.current.pitch});
    setCommsOpen(false);setClean(false);switchCam('shipA');
    setSession({...session,role:session.role==='crew'?'director':'crew'});
  };

  const interactionPrompt = useMemo(
    () => (session?.role === 'crew' ? computeInteractionPrompt(snapshot, session.crewId) : null),
    [snapshot, session]
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B1620]">
      {/* Isolated Three.js WebGL Mount Container — never torn down by React HUD updates */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {/* Lobby View */}
      {inLobby && (
        <LobbyOverlay
          onJoin={handleJoin}
          muted={muted}
          onToggleMute={handleToggleMute}
          connectionError={connectionError}
        />
      )}

      {/* Active Match / Practice / Director HUD */}
      {!inLobby && session && snapshot && (
        <>
          {clean && session.role==='director' ? <button aria-label="Tampilkan HUD" className="fixed top-3 right-3 z-20 rounded bg-black/40 px-3 py-2 text-white opacity-25 hover:opacity-100" onClick={()=>setClean(false)}>HUD</button> : <GameHud
            audioReady={audioReady}
            onTestAudio={()=>{
              setMuted(false);
              if(!prefs.fx&&!prefs.music&&!prefs.sea)changePrefs({...prefs,fx:1,sea:1,music:.48});
              soundRef.current?.testOutput();
              setAudioReady(!!soundRef.current?.running);
            }}
            studio={<Studio value={prefs} change={changePrefs} director={session.role==='director'} {...metrics}/>}
            admin={!!session.admin}
            onReview={toggleReview}
            passName={recipient?.playerName||recipient?.name}
            onBrawl={m=>netRef.current?.brawl(m)}
            onPass={()=>{if(recipient)netRef.current?.passPlank(recipient.id)}}
            onClean={()=>setClean(true)}
            onZoom={n=>worldRef.current?.nudgeCamera(n)}
            onResetCamera={resetCamera}
            onMove={(key,active)=>{const keys=worldRef.current?.director.keys; if(active)keys?.add(key);else keys?.delete(key)}}
            snapshot={snapshot}
            role={session.role}
            myCrewId={session.crewId}
            myTeam={session.team}
            connectionStatus={connectionStatus}
            pointerLocked={pointerLocked}
            interactionPrompt={interactionPrompt}
            commsOpen={commsOpen}
            onToggleComms={() => setCommsOpen((p) => !p)}
            onSendQuickComm={handleSendQuickComm}
            practiceInspectCamera={practiceInspectCamera}
            onTogglePracticeInspect={() => setPracticeInspectCamera((p) => !p)}
            onSwitchPracticeCrew={(slot) => netRef.current?.sendSwitchPracticeCrew(slot)}
            onPracticeAction={act=>{
              if(act==='tour'||act==='board'){
                setPracticeInspectCamera(false);
                const yaw=act==='board'?-Math.PI/2:0;
                Object.assign(lookRef.current,{yaw,pitch:-.08});
                worldRef.current?.updateViewOptions({localYaw:yaw,localPitch:-.08});
              }
              netRef.current?.sendPracticeAction(act)
            }}
            directorCameraMode={directorCameraMode}
            onSetDirectorCameraMode={switchCam}
            directorFocusCrewId={directorFocusCrewId}
            onSetDirectorFocusCrew={setDirectorFocusCrewId}
            directorBilgeShip={directorBilgeShip}
            onSetDirectorBilgeShip={setDirectorBilgeShip}
            onDirectorAction={handleDirectorAction}
            dockCollapsed={dockCollapsed}
            onToggleDock={() => setDockCollapsed((p) => !p)}
            muted={muted}
            onToggleMute={handleToggleMute}
            onLeave={handleLeave}
            onInteractClick={() => netRef.current?.sendInteract()}
            onHold={active => {touchHold.current = active}}
            onActionPulse={() => netRef.current?.sendFireOrPump()}
            onReleaseStation={() => netRef.current?.sendReleaseStation()}
            touchMode={touchMode}
            onToggleTouchMode={() => { touchMoveRef.current = {fwd:0,right:0}; touchHold.current = false; setTouchMode((p) => !p) }}
            onTouchMoveChange={(fwd, right) => {
              touchMoveRef.current = { fwd, right };
            }}
          />}

          <MatchEndModal
            snapshot={snapshot}
            canReset={!!session.admin || (session.role==='crew'&&!snapshot.hasAdmin)}
            onRematch={() => {
              if (snapshot.mode === 'practice') {
                netRef.current?.sendPracticeAction('reset_ship');
              } else {
                netRef.current?.sendDirectorAction('reset_match');
              }
            }}
            onReturnLobby={handleLeave}
          />
        </>
      )}
    </div>
  );
}

import {RoomSimulation, TICK_DT} from '../server/simulation.ts';
import type {JoinParams,NetworkCallbacks} from './networkClient.ts';
import type {ClientToServerMessage} from '../shared/types.ts';
declare global {interface Window {OAK_SOLO?: boolean}}

// Single-player transport for the self-contained edition. Simulate with
// the same fixed step as LAN, independent of GPU refresh.
export function startSolo(params:JoinParams,cb:NetworkCallbacks) {
  const id='solo';
  const room = new RoomSimulation('SOLO',params.mode);
  const seat=room.joinClient(id,params.role,params.playerName,params.team,params.slotIndex);
  const joined=()=>cb.onJoined({clientId:id,roomId:room.roomId,mode:room.mode,...seat});
  const publish=()=>{
    cb.onSnapshot(structuredClone(room.getSnapshotForClient(id)));
    room.flushPendingSounds();
  };
  cb.onStatus('connected');
  joined();
  publish();
  let last=performance.now();
  const timer=window.setInterval(()=>{
    const now=performance.now();
    if(document.hidden){last=now;return}
    last=Math.max(last,now-250);
    if(now-last < TICK_DT*1000) return;
    while(now-last>=TICK_DT*1000){room.step();last+=TICK_DT*1000}
    publish();
  },16);
  return {
    close:()=>window.clearInterval(timer),
    send(m:ClientToServerMessage){
      switch(m.type){
        case 'brawl':room.brawl(id,m.move);break;
        case 'input':room.handleInput(id,m.input);break;
        case 'interact':room.handleInteract(id);break;
        case 'release_station':room.handleReleaseStation(id);break;
        case 'fire_or_pump':room.handleFireOrPump(id);break;
        case 'quick_comm':room.handleQuickComm(id,m.index);break;
        case 'practice_action':room.handlePracticeAction(id,m.action);break;
        case 'director_action':room.handleDirectorAction(id,m.action,m.weather);break;
        case 'switch_practice_crew':{
          const next=room.switchPracticeCrew(id,m.slotIndex);
          if(next){seat.crewId=next;joined()}
        }
      }
    }
  };
}

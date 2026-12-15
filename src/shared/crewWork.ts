import type {CrewState} from './types.ts';

// Both sides resolve the same recipient. The server checks again on handoff.
export function plankRecipient(sender:CrewState, crew:CrewState[]){
  if(sender.down||(!sender.crate&&!sender.carryingPlank) || sender.location==='sea'||sender.station!=='none')return;
  let nearest:CrewState|undefined;
  let range=2.15;
  for(const other of crew){
    if(other.down||other.crate||other.id===sender.id||other.team!==sender.team||other.location!==sender.location||
      other.carryingPlank||other.station!=='none'||Math.abs(other.y-sender.y)>.8)continue;
    const distance=Math.hypot(other.x-sender.x,other.y-sender.y,other.z-sender.z);
    if(distance<range){range=distance;nearest=other}
  }
  return nearest;
}

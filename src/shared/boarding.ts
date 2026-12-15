import type {CrewState,ShipState} from './types.ts';
export function freshCrew(){
  return {crate:false,hp:100,down:0,guard:0,reloadHand:0,hit:0,reach:0,grace:0,work:0,rest:0,notice:'',noticeTime:0};
}
export function supplies(){
  return {medicine:5,oil:3,light:180,powder:36,rounds:36,reserve:3,claim:0,soaked:0};
}
export const cabins=[
  {x:-2.76,z:.6,label:'Klinik',action:'Rawat luka',key:'medicine'},
  {x:-2.76,z:-4.9,label:'Gudang',action:'Angkut peti cadangan',key:'reserve'},
  {x:2.76,z:-4.9,label:'Minyak',action:'Isi lentera',key:'oil'}
] as const;
export function stationAt(c:CrewState){
  return c.y< -1 && !c.carryingPlank ? cabins.find(s=>Math.hypot(c.x-s.x,c.z-s.z)<1.95):undefined;
}
export function beside(a:CrewState,b:CrewState,d=2.15){
  return a!==b && a.location!=='sea' && a.location===b.location && Math.abs(a.y-b.y)<1 &&
    Math.hypot(a.x-b.x,a.z-b.z)<=d;
}
export function byFlag(c:CrewState,s:ShipState){
  return c.location===s.id && c.y>1.9 && !c.down && Math.hypot(c.x,c.z-12)<2.85;
}
export function cargo(s:ShipState){
  const v=s.stores;
  return v.reserve*95+v.oil*5+v.medicine*2+v.powder+v.rounds*4+s.plankStock*13;
}

export function atDrop(c:CrewState){
  return c.y>=.95 && Math.hypot(c.x+3.12,c.z-5.5)<1.68;
}

import type { CrewState, ShipState } from '../shared/types';
import {PLANK_RACKS, STATION_MAP} from '../shared/shipLayout';

export function DamageGuide({crew,ship}: {crew:CrewState; ship:ShipState}) {
  const below = crew.y < 0.35;
  const open = ship.leaks.filter(l => !l.repaired);
  if (!ship.leaks.length || crew.location !== ship.id) return null;
  const done = !open.length && ship.bilgeWater < 0.1;
  const nearest = open.sort((a,b) =>
    Math.hypot(crew.x-a.localX,crew.z-a.localZ)-Math.hypot(crew.x-b.localX,crew.z-b.localZ))[0];
  const needWood = nearest && !crew.carryingPlank && ship.plankStock > 0;
  const patch = nearest && !needWood && crew.carryingPlank;
  const stairs = {x:0,z:below ? 4.2 : 7.7};
  const target = needWood ? PLANK_RACKS[below ? 1 : 0] :
    patch ? below ? {x:nearest.localX,z:nearest.localZ} : stairs :
    below ? stairs : STATION_MAP.pump.standPosition;
  const label = done ? 'Lambung aman' : needWood ? 'Ambil papan' :
    patch ? below ? 'Tambal lubang' : 'Turun ke bilge' : below ? 'Naik ke dek' :
    crew.station === 'pump' ? 'Kuras bilge' : 'Ke pompa';
  const distance = Math.hypot(target.x-crew.x,target.z-crew.z);
  const angle = (Math.atan2(target.x-crew.x,crew.z-target.z)+crew.yaw)*180/Math.PI;
  return <aside className="damage-guide">
    <div className="flex gap-2 items-center">
      {!done && <span className="text-xl text-[#f8bd5d]" style={{transform:'rotate('+angle+'deg)'}}>↑</span>}
      <div><strong>{label}</strong>{!done && ' · '+distance.toFixed(1)+' m'}
      <div className="text-[11px] text-[#c2d2dc]">{done ? 'Semua lubang tertutup' :
        crew.station !== 'none' && crew.station !== 'pump' ? 'Lepas stasiun dahulu' :
        needWood ? (below ? 'Rak di kiri tangga' : 'Rak kanan dekat palka') :
        patch ? below ? 'Dekati lalu tahan F atau ketuk Aksi dua kali' : 'Lewati palka tengah ke arah haluan' :
        below ? 'Ikuti tangga ke buritan' : open.length ? 'Papan habis · perlambat banjir' : 'Semua lubang tertutup'}</div></div>
    </div>
    <div className="mt-2 h-1 rounded bg-slate-600 overflow-hidden"><div className="h-full" style={{width:Math.min(100,ship.bilgeWater/65*100)+'%',background:ship.bilgeWater>=45?'#ff7465':'#69c9e5'}}/></div>
  </aside>;
}

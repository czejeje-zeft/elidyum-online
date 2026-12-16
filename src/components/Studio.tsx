import {useState} from 'react';
import {createPortal} from 'react-dom';
import type {ShipId} from '../shared/types';

const defaults={music:.48,sea:1,fx:1,listen:'both' as ShipId|'both',quality:-1,fov:64,cinematic:false};
type Settings=typeof defaults;
export const qualities=['Low','Medium','High','Ultra'];
export function preferences():Settings{
  try{
    const v=JSON.parse(localStorage.getItem('oak.studio')||'{}');
    if([v.fx,v.sea,v.music].every(x=>Number.isFinite(x)&&x>=0&&x<=1)
      && ['both','shipA','shipB'].includes(v.listen) && [-1,0,1,2,3].includes(v.quality)
      && Number.isFinite(v.fov)&&v.fov>=35&&v.fov<=95 && typeof v.cinematic==='boolean')return v;
  }catch{}
  return defaults;
}
export function Studio({value:v,change,director,stats,theme}:{
  value:Settings;change:(settings:Settings)=>void;director:boolean;stats:string;theme:string
}){
  const [open,toggle]=useState(false);
  const patch=(next:Partial<Settings>)=>change({...v,...next});
  return <>
    <button className="oak-studio-trigger" onClick={()=>{document.exitPointerLock?.();toggle(true)}}>Studio</button>
    {open && createPortal(<div className="oak-studio" role="dialog" aria-label="Studio" onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')toggle(false)}}>
      <header><b>STUDIO</b><button onClick={()=>toggle(false)}>Tutup ×</button></header>
      <output>{stats}</output>
      <h3>Audio · {theme}</h3>
      {([['music','Musik'],['fx','Efek'],['sea','Laut & angin']] as const).map(([key,label])=>
        <label key={key}>{label}<input type="range" min="0" max="100" value={Math.round(v[key]*100)}
          onChange={e=>patch({[key]:Number(e.target.value)/100})}/>{Math.round(v[key]*100)}%</label>)}
      {director && <label>Fokus suara<select value={v.listen} onChange={e=>patch({listen:e.target.value as Settings['listen']})}>
        <option value="both">Kedua kapal</option><option value="shipA">Merah</option><option value="shipB">Biru</option>
      </select></label>}
      <h3>Visual</h3>
      <label>Kualitas<select value={v.quality} onChange={e=>patch({quality:Number(e.target.value)})}>
        {['Auto',...qualities].map((q,i)=><option key={q} value={i-1}>{q}</option>)}
      </select></label>
      {director && <>
        <label>FOV dasar<input type="range" min="35" max="95" value={v.fov} onChange={e=>patch({fov:Number(e.target.value)})}/>{v.fov}°</label>
        <label>Gerak sinematik<input type="checkbox" checked={v.cinematic} onChange={e=>patch({cinematic:e.target.checked})}/></label>
        <p>Pinch atau gulir untuk zoom. Geser dengan dua jari atau Shift + seret. Mata Kru mengikuti arah pemain.</p>
      </>}
      <button onClick={()=>change(defaults)}>Pulihkan setelan awal</button>
    </div>,document.body)}
  </>
}

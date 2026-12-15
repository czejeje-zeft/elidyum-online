import * as T from 'three';
import type {MaterialLibrary} from './materials';
import type {ShipState} from '../shared/types';
import {cabins} from '../shared/boarding';
import {DECK_Y} from '../shared/shipLayout';

export function fitHold(root:T.Group,m:MaterialLibrary){
  const oak=m.plankOak, dark=m.darkTrimWood, metal=m.brass;
  const enamel=(color:number)=>new T.MeshStandardMaterial({color,roughness:.7});
  const jade=enamel(0x13625f),red=enamel(0xb64633),cloth=enamel(0xead7af),blue=enamel(0x173e53);
  const deck=DECK_Y.BILGE;
  const front=new T.Group();root.add(front);
  const attach=(mesh:T.Object3D)=>{
    const {x,y,z}=mesh.position;
    (x>1.74&&y<deck+2.47&&z<4&&z>-6.7?front:root).add(mesh);
  };
  function box(x:number,y:number,z:number,w:number,h:number,d:number,mat:T.Material){
    const a=new T.Mesh(new T.BoxGeometry(w,h,d),mat);
    a.position.set(x,y+deck,z);attach(a);return a;
  }
  function sign(word:string,x:number,y:number,z:number,angle:number,w:number,h:number){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='#0c2830';ctx.fillRect(0,0,512,128);
    ctx.lineWidth=5;ctx.strokeStyle='#e6b766';ctx.strokeRect(7,7,498,114);
    ctx.fillStyle='#ffe3a5';ctx.textAlign='center';ctx.font='bold 61px Georgia,serif';
    ctx.fillText(word.toUpperCase(),256,85,465);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    const panel=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map}));
    panel.position.set(x,y+deck,z);panel.rotation.y=angle;attach(panel);
  }
  const table=DECK_Y.MAIN-deck;
  box(-3.39,table+.48,5.5,.46,.72,1.34,dark);
  box(-3.39,table+.87,5.5,.5,.08,1.36,oak);
  for(const z of [5.03,5.97])box(-3.39,table+.48,z,.51,.78,.048,metal);
  sign('Bekal',-3.11,table+.54,5.5,Math.PI/2,.81,.25);
  box(0,2.715,-2.26,6.82,.12,12.88,m.weatheredHull);
  for(const side of [-1,1])box(side*2.32,2.715,6,2.1,.12,3.64,m.weatheredHull);
  // Keep a continuous sight line down the aisle and through the arched partition.
  for(const z of [3.65,2,-.88,-2.2,-3.55,-6.24]){
    box(0,2.59,z,7,.23,.22,dark);
    for(const side of [-1,1]){
      box(3*side,1.29,z,.2,2.64,.24,dark);
      box(2.76*side,2.27,z,.17,.96,.22,oak).rotation.z=-side*.74;
      box(3*side,1.92,z,.23,.1,.26,metal);
    }
  }
  for(const side of [-1,1]){
    box(side*3.18,1.03,-1.7,.1,2.12,11.5,m.weatheredHull);
    box(side*3.1,1.87,-1.7,.12,.12,11.5,metal);
  }
  for(let i=0;i<11;i++)box(0,.12+i*.25,-7.03,6.5,.238,.18,i%2?dark:m.weatheredHull);
  // Compass rose in the forward panel
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    const needle=new T.Mesh(new T.ConeGeometry(.098,i%2?.39:.68,4),i%2?cloth:metal);
    needle.position.set(-Math.sin(a)*.26,deck+1.4+Math.cos(a)*.26,-6.87);
    needle.rotation.z=a;root.add(needle);
  }
  const ring=new T.Mesh(new T.TorusGeometry(.68,.034,6,40),metal);
  ring.position.set(0,deck+1.4,-6.86);root.add(ring);
  const stock:{mesh:T.Mesh,key:typeof cabins[number]['key'],min:number}[]=[];
  for(const {x,z,key,label} of cabins){
    const side=Math.sign(x),tint=key==='medicine'?red:key==='oil'?blue:dark;
    const face=side*2.49;
    box(side*2.82,.84,z,.58,1.08,1.45,dark);
    box(side*2.81,1.4,z,.65,.065,1.5,oak);
    box(side*2.51,.8,z,.06,.9,1.3,tint);
    for(const offset of [-.63,.63]){
      box(face,.83,z+offset,.05,1.04,.04,metal);
    }
    if(key==='medicine'){
      box(face+.04,.86,z,.035,.43,.125,cloth);
      box(face+.04,.86,z,.035,.125,.43,cloth);
    }else{
      box(side*2.44,.81,z,.065,.08,.26,metal);
    }
    for(let j=0;j<3;j++){
      const mesh=box(side*2.44,.48,z+.17*(j-1),.04,.044,.12,metal);
      stock.push({mesh,key,min:j+1});
    }
    box(side*2.94,1.69,z,.18,.36,1.39,jade);
    sign(label,side*2.835,1.69,z,-side*Math.PI/2,1.24,.3);
  }
  return {dynamic:stock.map(v=>v.mesh),update:(ship:ShipState,cut:boolean)=>{
    front.visible=!cut;
    for(const v of stock)v.mesh.visible=ship.stores[v.key]>=v.min;
  }};
}

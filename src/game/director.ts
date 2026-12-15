import * as T from 'three';
import type {CrewState, ShipState, ShipId, DirectorCameraMode} from '../shared/types';
import {localToWorld} from '../shared/shipLayout';
import type {WorldViewOptions} from './worldController';

export const views: [DirectorCameraMode,string][] = [
 ['tactical','Duel Taktis'],['shipA','Merah'],['shipB','Biru'],['overhead','Atas'],
 ['crewPOV','Mata Kru'],['follow','Ikuti Kru'],['bilgeCutaway','Bilge'],['free','Bebas'],['hold','Interior']
];
export class DirectorRig {
  private eye=new T.Vector3();
  private target=new T.Vector3();
  private direction=new T.Vector3();
  private right=new T.Vector3();
  private focus=new T.Vector3();
  private last='';
  public zoom=1;
  public keys=new Set<string>();
  public reset(){this.zoom=1;this.last='';this.keys.clear()}
  public adjust(factor:number){this.zoom=T.MathUtils.clamp(this.zoom*factor,0.5,2.4)}
  public update(camera:T.PerspectiveCamera,o:WorldViewOptions,ships:Record<ShipId,ShipState>,crew:CrewState|undefined,dt:number){
    const a=ships.shipA,b=ships.shipB;
    const mode=o.directorCameraMode;
    const angle=o.orbitYawOffset, pitch=o.orbitPitchOffset;
    const d=this.zoom, eye=this.eye, at=this.target;
    const mx=(a.x+b.x)*.5,mz=(a.z+b.z)*.5;
    const span=Math.hypot(a.x-b.x,a.z-b.z);
    const key=mode+(mode==='follow'?crew?.id:(mode==='bilgeCutaway'||mode==='hold')?o.directorBilgeShip:'');
    const cut=this.last!==key;
    this.last=key;
    if(mode==='free'){
      if(cut) camera.position.set(mx,18,mz+46);
      camera.rotation.set(-pitch,angle,0,'YXZ');
      camera.getWorldDirection(this.direction);
      this.right.crossVectors(this.direction,camera.up).normalize();
      const k=(key:string)=>Number(this.keys.has(key));
      const v=dt*(k('ShiftLeft')?46:14);
      camera.position.addScaledVector(this.direction,v*(k('KeyW')-k('KeyS'))).addScaledVector(this.right,v*(k('KeyD')-k('KeyA')));
      camera.position.y+=v*(k('KeyE')-k('KeyQ'));
      camera.position.y=T.MathUtils.clamp(camera.position.y,0.6,155);
      return;
    }
    if(mode==='shipA'||mode==='shipB'){
      const ship=ships[mode],yaw=angle+ship.yaw+.67;
      const elev=T.MathUtils.clamp(pitch+.12,.03,1.48);
      const radius=34*d/Math.min(1,camera.aspect);
      at.set(ship.x,ship.y+5,ship.z);
      eye.set(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)).multiplyScalar(radius).add(at);
    }else if(mode==='follow'&&crew){
      const ship=crew.location==='sea'?null:ships[crew.location];
      const pos=ship?localToWorld(ship,crew.x,crew.y+1.18,crew.z):crew;
      const yaw=(ship?.yaw??0)+crew.yaw+angle;
      at.set(pos.x,pos.y+(ship?0:1),pos.z);
      const len=crew.y<0 && ship ? 1.6 : 3.7;
      eye.set(Math.sin(yaw)*len,Math.min(len*.8,pitch*len+.32),Math.cos(yaw)*len).multiplyScalar(d).add(at);
    }else if(mode==='hold'){
      const ship=ships[o.directorBilgeShip];
      const z=T.MathUtils.clamp(3.55+15*(d-1),-5.7,3.8);
      const p=localToWorld(ship,0,-.12,z);
      const q=localToWorld(ship,-Math.sin(angle),-.12+(.19-pitch),z-Math.cos(angle));
      eye.set(p.x,p.y,p.z);at.set(q.x,q.y,q.z);
    }else if(mode==='bilgeCutaway'){
      const ship=ships[o.directorBilgeShip];
      const pos=localToWorld(ship,13*d,1.6+pitch*2,Math.sin(angle)*10);
      const look=localToWorld(ship,0,-.35,Math.sin(angle)*6);
      eye.set(pos.x,Math.max(.65,pos.y),pos.z);at.set(look.x,look.y,look.z);
    }else{
      at.set(mx,2,mz);
      const radius=(span*.5+20)*1.78*d/Math.min(1,camera.aspect);
      const elev=mode==='overhead'?1.555:T.MathUtils.clamp(.26+pitch,.12,1.42);
      const yaw=angle+Math.atan2(-(b.z-a.z),b.x-a.x);
      eye.set(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)).multiplyScalar(radius).add(at);
    }
    const alpha=cut?1:1-Math.exp(-11*dt);
    camera.position.lerp(eye,alpha);
    this.focus.lerp(at,alpha);
    camera.lookAt(this.focus);
  }
  public wheel(camera:T.Camera,mode:DirectorCameraMode,delta:number){
    if(mode==='free')camera.translateZ(T.MathUtils.clamp(delta*.04,-7,7));
    else if(mode!=='crewPOV')this.adjust(Math.exp(delta*.0016));
  }
}

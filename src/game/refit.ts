import * as T from 'three';
import type {MaterialLibrary} from './materials';
import {getShipHalfBeam} from '../shared/shipLayout';

type Point=[number,number,number];
export function refit(root:T.Group,m:MaterialLibrary,accent:T.Material,main:T.Group,fore:T.Group){
  const beam=(a:Point,b:Point,r:number,mat:T.Material=m.rope)=>{
    const from=new T.Vector3(...a),to=new T.Vector3(...b);
    const mesh=new T.Mesh(new T.CylinderGeometry(r,r,from.distanceTo(to),7),mat);
    mesh.position.lerpVectors(from,to,.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),to.sub(from).normalize());
    mesh.castShadow=true; root.add(mesh);
  };
  const spar=(group:T.Group,w:number,y:number)=>{
    const yard=new T.Mesh(new T.CylinderGeometry(.073,.094,w+.8,10),m.darkTrimWood);
    yard.rotation.z=Math.PI/2;yard.position.y=y;group.add(yard);
    const geo=new T.PlaneGeometry(w,1,24,12);
    const p=geo.attributes.position;
    for(let i=0;i<p.count;i++){
      const u=p.getX(i)*2/w,v=.5-p.getY(i);
      p.setXYZ(i,u*w*.5*(.72+.28*v),-v*(1-.09*(1-u*u)),-.12-Math.sin(v*Math.PI)*(.7-u*u*.42));
    }
    geo.computeVertexNormals();
    const sail=new T.Mesh(geo,m.sailTeamA.clone());
    sail.material.map=null;
    sail.material.color.set(0xf3e2c1);
    sail.position.set(0,y-.12,-.12);sail.castShadow=true;group.add(sail);
    return sail;
  };
  const top=spar(main,8.6,4.75),front=spar(fore,6.35,3.28);
  for(const sign of [-1,1]){
    const x=3.55*sign;
    for(let i=0;i<=8;i++){
      const z=9.14+i*.74;
      beam([x,2.4,z],[x,3.42,z],i%4===0?.095:.05,m.darkTrimWood);
      beam([x,3.28,z],[x,3.35,z],.081,m.brass);
    }
    beam([x,2.95,9.1],[x,2.95,15.1],.035);
    for(const [z,h,w] of [[-1.2,19,3.9],[-9.2,15.2,3.4]]){
      for(const off of [-.8,.8])beam([sign*w,2.29,z+off],[0,h,z],.029);
      beam([sign*3.74,2.3,z+5],[0,h,z],.04);
    }
    for(let j=0;j<25;j++){
      const z=-14.8+j*1.2;
      const gunwale=(v:number):Point=>[sign*(getShipHalfBeam(v)*.963+.035),
        2.32+(v>8.2?1.28*((v-8.2)/7.3)**1.15:v< -10?.95*((-10-v)/5.5)**1.15:0),v];
      const a=gunwale(z),b=gunwale(z+1.2);
      beam(a,b,.102,m.darkTrimWood);
      a[1]-=.14;b[1]-=.14;
      beam(a,b,.048,m.brass);
      a[1]-=.19;b[1]-=.19;
      a[0]*=1.05;b[0]*=1.05;
      beam(a,b,.125,accent);
    }
    for(let i=0;i<4;i++){
      const x=sign*(.48+i*.25);
      beam([x,2.45,9.1],[x,3.30,9.1],.035,m.darkTrimWood);
    }
  }
  for(let i=-2;i<=2;i++){
    const x=1.12*i;
    for(const offset of [-.14,.14])beam([x+offset,1.04,15.69],[x+offset,2.06,15.69],.023,m.darkTrimWood);
    beam([x-.42,1.53,15.69],[x+.42,1.53,15.69],.026,m.darkTrimWood);
  }
  for(const y of [1.0,2.13,3.42,3.9])beam([-3.2,y,15.65],[3.2,y,15.65],.064,m.brass);
  for(const [x,z,y,r] of [[0,-1.2,1.15,2.6],[0,-9.2,1.15,2.1],[0,11.5,2.45,1.8],[0,2.5,1.15,1.65],[-3.1,13.8,2.45,1.25],[3,13.9,2.45,1.25]]){
    const shade=new T.Mesh(new T.PlaneGeometry(r,r),m.contactShadowMat);
    shade.rotation.x=-Math.PI/2;shade.position.set(x,y+.017,z);root.add(shade);
  }
  return {top,front};
}

export function fillSail(mesh:T.Mesh,clock:number,strength:number){
  const geo=mesh.geometry, p=geo.attributes.position,uv=geo.attributes.uv;
  if(!geo.userData.rest)geo.userData.rest=p.array.slice();
  const rest=geo.userData.rest;
  for(let i=0;i<p.count;i++){
    const u=uv.getX(i),drop=1-uv.getY(i);
    const ripple=Math.sin(u*27+clock*4-drop*3)*.06+Math.sin(u*10-clock*2+drop)*.1;
    p.setZ(i,rest[3*i+2]+drop*ripple*strength);
    p.setY(i,rest[3*i+1]+drop*drop*(ripple*.5+.22*Math.sin(u*Math.PI))*strength);
  }
  p.needsUpdate=true;geo.computeVertexNormals();
}

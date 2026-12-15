import * as T from 'three';
import parts from './crewMesh.json';
import type {SailorRig} from './sailorRig';
import type {ShipState} from '../shared/types';

export function crewMesh(part:keyof typeof parts){
  const [n,data]=parts[part] as [number,number[]];
  const geo=new T.BufferGeometry(),indices:number[]=[],uv:number[]=[];
  const rows=data.length/(3*n);
  for(let j=0;j<rows;j++)for(let i=0;i<n;i++){
    const a=j*n+i,b=j*n+(i+1)%n;
    uv.push(i/n,j/(rows-1));
    if(j+1<rows)indices.push(a,b,a+n,b,b+n,a+n);
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(data,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.scale(.001,.001,.001);
  geo.computeVertexNormals();
  return geo;
}

// Two-segment analytic reach, in torso space. The wheel's rim or the lever
// determines the palm position. The elbow pole is outboard and down.
const down=new T.Vector3(0,-1,0),v=new T.Vector3(),bend=new T.Vector3(),q=new T.Quaternion();
export function grip(rig:SailorRig,ship:ShipState,pump:boolean){
  const torso=rig.torso;
  rig.hips.updateMatrix();torso.updateMatrix();
  const inv=torso.matrix.clone().premultiply(rig.hips.matrix).invert();
  const theta=Math.sin(ship.pumpPhase)*.44;
  for(const side of [-1,1]){
    const arm=side<0?rig.leftArm:rig.rightArm;
    const wrist=side<0?rig.leftForearm:rig.rightForearm;
    const turn=.31*Math.sin(ship.wheelSpin);
    const a=side*.91+turn;
    if(pump)v.set(side*.20,1.16-.50*Math.sin(theta),-.80+.50*Math.cos(theta));
    else v.set(.403*Math.sin(a),.96+.403*Math.cos(a),-.51);
    v.divideScalar(rig.archetype.heightScale).applyMatrix4(inv).sub(arm.position);
    const d=T.MathUtils.clamp(v.length(),.055,.553);
    v.normalize();
    const l=.275,h=.28;
    const along=(l*l-h*h+d*d)/(2*d);
    bend.set(side*.52,-1,.3);bend.addScaledVector(v,-bend.dot(v)).normalize();
    bend.multiplyScalar(Math.sqrt(Math.max(0,l*l-along*along))).addScaledVector(v,along);
    arm.quaternion.setFromUnitVectors(down,bend.clone().normalize());
    v.multiplyScalar(d).sub(bend).normalize().applyQuaternion(q.copy(arm.quaternion).invert());
    wrist.quaternion.setFromUnitVectors(down,v);
  }
}

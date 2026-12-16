import type {RoomSnapshot} from '../shared/types.ts';

export const moods=['Berlayar','Siaga','Pertempuran','Boarding','Penutup'];
export function mood(s:RoomSnapshot){
  if(s.phase==='ended') return 4;
  if(s.phase!=='playing') return 0;
  const {shipA:a,shipB:b}=s.ships;
  if(s.crew.some(c=>c.location!=='sea' && s.ships[c.location].team!==c.team)) return 3;
  if(s.projectiles.length || s.soundEvents.some(e=>['hit','ram','cannon','sabotage'].includes(e.kind))
    || [a,b].some(h=>['critical','sinking'].includes(h.sinkState))) return 2;
  return Math.hypot(a.x-b.x,a.z-b.z)<55 || s.stormIntensity>.65 ? 1 : 0;
}

// Original 6/8 theme. All layers share one clock and change on eighth notes.
export class Score {
  private timer=0;
  private next=0;
  private beat=0;
  private hold=0;
  level=-1;
  private ctx:AudioContext;
  private out:GainNode;
  constructor(ctx:AudioContext,out:GainNode){this.ctx=ctx;this.out=out}
  update(s:RoomSnapshot|null){
    if(!s){
      window.clearInterval(this.timer);
      this.timer=0;this.level=-1;this.hold=0;
      return;
    }
    const level=mood(s), now=this.ctx.currentTime;
    if(level===4 || this.level===4 || this.level<0 || s.phase==='lobby'){
      if(this.level!==level){this.beat=0;this.next=now+.04;this.hold=0}
    } else if(level<this.level && now<this.hold) return;
    if(level>=2 && level<4) this.hold=now+5;
    this.level=level;
    if(!this.timer) this.timer=window.setInterval(this.schedule,65);
  }
  private note(at:number,midi:number,length:number,volume:number,type:OscillatorType='sine',drum=false){
    const osc=this.ctx.createOscillator(), env=this.ctx.createGain();
    osc.type=type;
    osc.frequency.value=440*2**((midi-69)/12);
    if(drum) osc.frequency.exponentialRampToValueAtTime(48,at+.12);
    env.gain.setValueAtTime(0,at);
    env.gain.linearRampToValueAtTime(volume,at+(drum?.005:Math.min(.085,length*.12)));
    env.gain.exponentialRampToValueAtTime(.0001,at+length);
    osc.connect(env).connect(this.out);
    osc.start(at);osc.stop(at+length+.01);
  }
  private schedule=()=>{
    const now=this.ctx.currentTime,l=this.level;
    if(l<0 || this.ctx.state!=='running')return;
    this.next=Math.max(now+.01,this.next);
    while(this.next<now+.16){
      const t=this.next,i=this.beat++,p=i%6, bar=Math.floor(i/6)%8;
      const root=[38,34,41,36,38,43,33,38][bar];
      this.next+=[.32,.26,.215,.18,.36][l];
      if(l===4){
        if(i<4)this.note(t,[38,57,62,69][i],3,.23,'triangle');
        continue;
      }
      if(!p){
        this.note(t,root,2.7,.22,'triangle');
        this.note(t,root+7,2,.105);
      }
      if(p===0 || p===3 || (p===5 && bar%2)){
        const phrase=[[69,65,64],[62,65,69],[72,69,65],[67,64,60],[62,69,72],[70,67,65],[64,61,57],[62,57,64]];
        this.note(t,phrase[bar][p===0?0:p===3?1:2],1.3,.14,'triangle');
      }
      if(l>=1 && (p%3===0 || l>=2))this.note(t,root+[12,19,24,19,12,19][p],.34,.1,'triangle');
      if(l>=2 && (p%3===0 || (l===3 && p===5)))this.note(t,48,.38,p===0?.35:.22,'sine',true);
      if(l===3 && p%3===1)this.note(t,root+31,.18,.075,'triangle');
    }
  }
}

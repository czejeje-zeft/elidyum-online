import {Score,moods} from './score';
import type { RoomSnapshot, ShipId, SoundEvent } from '../shared/types.ts';

/**
 * 100% procedural Web Audio API maritime sound engine with physical 3D distance attenuation.
 * Zero external MP3/WAV dependencies.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private playedIds = new Set<string>();

  private score?:Score;
  private fx?:GainNode;
  private music?:GainNode;
  private sea?:GainNode;
  private duck?:GainNode;
  private mix={music:.48,fx:1,sea:1,listen:'both' as ShipId|'both'};
  private room:RoomSnapshot|null=null;
  private director=false;
  get theme(){return moods[this.score?.level??-1]??'—'}
  setMix(mix:typeof this.mix){
    this.mix=mix;
    if(!this.ctx)return;
    for(const key of ['music','fx','sea'] as const)
      this[key]?.gain.setTargetAtTime(mix[key],this.ctx.currentTime,.025);
  }
  sync(room:RoomSnapshot|null,director:boolean){
    this.room=room;this.director=director;
    if(!room)this.playedIds.clear();
    this.score?.update(room);
  }
  get running(){return this.initialized && this.ctx?.state==='running'}

  private releaseAudio(){
    this.score?.update(null);
    this.score=undefined;
    if(this.ctx && this.ctx.state!=='closed')void this.ctx.close().catch(()=>{});
    this.ctx=null;
    this.initialized=false;
    this.masterGain=null;
  }

  // Rebuild the device graph inside a real tap, including after app switching.
  public testOutput(){
    this.releaseAudio();
    this.muted=false;
    this.unlock();
    const ctx=this.ctx,master=this.masterGain;
    if(!ctx || !master)return;
    for(const [i,hz] of [587,880].entries()){
      const tone=ctx.createOscillator(),gain=ctx.createGain();
      const t=ctx.currentTime+.05+i*.23;
      tone.frequency.value=hz;
      gain.gain.setValueAtTime(0,t);
      gain.gain.linearRampToValueAtTime(.18,t+.015);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.36);
      tone.connect(gain).connect(master);
      tone.start(t);tone.stop(t+.38);
    }
  }

  public unlock(): void {
    if(this.ctx?.state==='closed')this.releaseAudio();
    if (this.initialized) {
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        void this.ctx.resume().catch(()=>{});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      if(ctx.state!=='running')void ctx.resume().catch(()=>{});

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : .88;
      const compressor=ctx.createDynamicsCompressor();
      compressor.threshold.value=-13;
      compressor.knee.value=8;
      compressor.ratio.value=8;
      compressor.attack.value=.004;
      compressor.release.value=.19;
      master.connect(compressor).connect(ctx.destination);
      this.masterGain = master;
      this.fx=ctx.createGain();this.fx.connect(master);
      this.sea=ctx.createGain();this.sea.connect(master);
      this.music=ctx.createGain();
      const presence=ctx.createBiquadFilter();
      presence.type='highshelf';
      presence.frequency.value=360;
      presence.gain.value=5;
      this.music.connect(presence).connect(master);
      this.duck=ctx.createGain();this.duck.connect(this.music);
      this.setMix(this.mix);
      this.score=new Score(ctx,this.duck);
      this.score.update(this.room);

      // Create reusable 2-second white noise buffer
      const length = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Ambient Ocean Swell loop
      const oceanSrc = ctx.createBufferSource();
      oceanSrc.buffer = buf;
      oceanSrc.loop = true;
      const oceanFilter = ctx.createBiquadFilter();
      oceanFilter.type = 'lowpass';
      oceanFilter.frequency.value = 260;
      const oceanGain = ctx.createGain();
      oceanGain.gain.value = 0.14;
      oceanSrc.connect(oceanFilter);
      oceanFilter.connect(oceanGain);
      oceanGain.connect(this.sea);
      oceanSrc.start();
      this.oceanFilter = oceanFilter;
      this.oceanGain = oceanGain;

      // Ambient Wind Howl loop
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 520;
      windFilter.Q.value = 2.6;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.04;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.sea);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      this.initialized = true;
    } catch {
      this.releaseAudio();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : .88, this.ctx.currentTime, 0.06);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateAmbience(stormIntensity: number, time: number): void {
    if (!this.initialized || !this.ctx || !this.oceanFilter || !this.oceanGain || !this.windFilter || !this.windGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const swellPulse = Math.sin(time * 0.42) * 0.5 + 0.5;
    this.oceanFilter.frequency.setTargetAtTime(210 + stormIntensity * 340 + swellPulse * 110, now, 0.2);
    this.oceanGain.gain.setTargetAtTime(0.21 + stormIntensity * 0.16, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(380 + stormIntensity * 520 + Math.sin(time * 0.7) * 90, now, 0.2);
    this.windGain.gain.setTargetAtTime(0.065 + stormIntensity * 0.14, now, 0.2);
  }

  public processEvents(events: SoundEvent[], listenerPos: { x: number; y: number; z: number }): void {
    if (!this.initialized || !this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;

    for (const ev of events) {
      if (this.playedIds.has(ev.id)) continue;
      this.playedIds.add(ev.id);
      if (this.playedIds.size > 160) {
        const first = this.playedIds.values().next().value;
        if (first) this.playedIds.delete(first);
      }

      // Physical 3D inverse-distance attenuation (audible clearly near deck, fades realistically across sea)
      const distance=(p:typeof listenerPos)=>Math.hypot(ev.x-p.x,ev.y-p.y,ev.z-p.z);
      let dist=distance(listenerPos);
      if(this.director && this.room){
        const ships=this.room.ships;
        dist=this.mix.listen==='both'?Math.min(distance(ships.shipA),distance(ships.shipB)):distance(ships[this.mix.listen]);
        dist=Math.min(dist,this.mix.listen==='both'?14:90);
      }
      const refDist = ev.kind === 'cannon' || ev.kind === 'bell' || ev.kind === 'ram' ? 28 : 9;
      const gain = Math.min(1, refDist / (refDist + dist)) * ev.intensity;
      if (gain < 0.03) continue;

      if(this.duck && this.mix.fx && ['cannon','hit','ram','sabotage'].includes(ev.kind)){
        const t=this.ctx.currentTime,g=this.duck.gain;
        g.cancelScheduledValues(t);g.setTargetAtTime(.35,t,.018);g.setTargetAtTime(1,t+.32,.25);
      }
      this.playSynthesized(ev.kind, gain);
    }
  }

  private playSynthesized(kind: SoundEvent['kind'], volume: number): void {
    const ctx = this.ctx!;
    const master = this.fx!;
    const now = ctx.currentTime;

    if (kind === 'cannon') {
      // Deep punchy cannon blast + low-frequency shockwave
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
      oscGain.gain.setValueAtTime(volume * 0.9, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start(now);
      osc.stop(now + 0.46);

      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer!;
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(950, now);
      flt.frequency.exponentialRampToValueAtTime(140, now + 0.65);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(volume * 0.85, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      noise.connect(flt);
      flt.connect(nGain);
      nGain.connect(master);
      noise.start(now);
      noise.stop(now + 0.7);
      return;
    }

    if (kind === 'hit' || kind === 'ram') {
      // Splintering timber / heavy hull impact
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer!;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(kind === 'ram' ? 240 : 620, now);
      flt.Q.value = 1.4;
      const g = ctx.createGain();
      const dur = kind === 'ram' ? 0.75 : 0.36;
      g.gain.setValueAtTime(volume * 0.85, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      noise.connect(flt);
      flt.connect(g);
      g.connect(master);
      noise.start(now);
      noise.stop(now + dur + 0.02);
      return;
    }

    if (kind === 'splash') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer!;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(1100, now);
      flt.frequency.exponentialRampToValueAtTime(320, now + 0.52);
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume * 0.55, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      noise.connect(flt);
      flt.connect(g);
      g.connect(master);
      noise.start(now);
      noise.stop(now + 0.58);
      return;
    }

    if (kind === 'pump') {
      // Wooden piston stroke + water splash
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
      g.gain.setValueAtTime(volume * 0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.17);
      return;
    }

    if (kind === 'repair' || kind === 'sabotage') {
      // Crisp wooden hammer knock
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(kind === 'sabotage' ? 195 : 280, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 650;
      g.gain.setValueAtTime(volume * 0.42, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(flt);
      flt.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.12);
      return;
    }

    if (kind === 'bell') {
      // Brass ship's bell harmonic ring
      for (const freq of [660, 1325, 1995]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime((volume * 0.25) / (freq / 660), now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 1.5);
      }
    }
  }

  public dispose(): void {
    this.sync(null,false);
    this.releaseAudio();
  }
}

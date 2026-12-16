import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomSimulation} from '../src/server/simulation.ts';
import {PLANK_RACKS,STATION_MAP} from '../src/shared/shipLayout.ts';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';
import WebSocket from 'ws';

test('practice handover releases helm',()=>{
 const room=new RoomSimulation('TEST','practice');
 room.joinClient('one','crew','One','A',0);
 room.handleInteract('one');
 assert.equal(room.ships.shipA.helmOccupantId,'A_0');
 room.switchPracticeCrew('one',1);
 room.handleInteract('one');
 assert.equal(room.ships.shipA.helmOccupantId,'A_1');
 room.leaveClient('one');
 assert.equal(room.ships.shipA.helmOccupantId,null);
});

test('plank, held repair, pumping and reset with station fixtures',()=>{
 const room=new RoomSimulation('TEST','practice');
 room.joinClient('p','crew','Pilot','A',0);
 const c=room.crew[0],ship=room.ships.shipA;
 room.handlePracticeAction('p','spawn_leak');
 Object.assign(c,PLANK_RACKS[0]);
 room.handleInteract('p');
 assert.ok(c.carryingPlank);
 const l=ship.leaks[0];
 Object.assign(c,{x:l.localX*.8,y:-1.65,z:l.localZ});
 room.handleInput('p',{actionHold:true,jump:true,yaw:0,pitch:0});
 for(let i=0;i<43;i++)room.step();
 assert.ok(l.repaired && !c.carryingPlank && c.isGrounded);
 Object.assign(c,STATION_MAP.pump.standPosition);
 room.handleInteract('p');
 assert.equal(c.station,'pump');
 for(let i=0;i<150;i++)room.step();
 assert.ok(ship.bilgeWater<0.1 && room.stats.teamAWaterPumped>0);
 room.handlePracticeAction('p','reset_ship');
 assert.equal(room.crew[0].playerName,'Pilot');
 assert.equal(room.ships.shipA.leaks.length,0);
});

test('simultaneous defeat freezes results and allows a rematch',()=>{
 const r=new RoomSimulation('draw','match');
 r.joinClient('a','crew','one','A');r.joinClient('b','crew','two','B');
 runTicks(r,300);
 r.ships.shipA.sinkState=r.ships.shipB.sinkState='sunk';
 r.step();
 assert.equal(r.winner,'draw');
 const t=r.simTime;
 r.step();assert.equal(r.simTime,t);
 r.resetMatch();assert.equal(r.phase,'lobby');runTicks(r,300);assert.equal(r.phase,'playing');assert.equal(r.winner,null);
});

test('LAN eight crew + Director, helm handoff, team comms, idle room and private practice',{timeout:24000},async t=>{
 const port=32000+Math.floor(Math.random()*15000);
 const server=spawn(process.execPath,['server.ts','--production'],{env:{...process.env,PORT:String(port)}});
 const all=[];
 t.after(()=>{all.forEach(c=>c.ws.terminate());server.kill()});
 await once(server.stdout,'data');
 async function connect(role,team,slotIndex,mode='match',roomId='DUEL-01'){
   const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');
   const c={ws,send:m=>ws.send(JSON.stringify(m)),frames:0};
   all.push(c);
   ws.on('message',raw=>{
     const m=JSON.parse(raw);
     if(m.snapshot){c.snap=m.snapshot;c.frames++}
     else if(m.type==='joined')c.join=m;
     else if(m.type==='error')c.error=m.message;
   });
   await once(ws,'open');
   c.send({type:'join',roomId,mode,role,team,slotIndex,playerName:'Test'+slotIndex});
   return c;
 }
 async function until(fn){for(let i=0;i<100;i++){if(fn())return;await sleep(20)}assert.fail('state timeout '+fn)}
 await sleep(350);
 for(const team of ['A','B'])for(let i=0;i<4;i++)await connect('crew',team,i);
 const d=await connect('director');
 await until(()=>all.every(c=>c.snap?.connectedPlayers===9));
 assert.ok(d.snap.matchElapsed<0.34);
 assert.ok(d.snap.countdown>0);
 for(let i=0;i<120 && d.snap.phase==='lobby';i++)await sleep(100);
 assert.equal(d.snap.phase,'playing');
 assert.equal(new Set(all.slice(0,8).map(c=>c.join.crewId)).size,8);
 all[0].send({type:'interact'});
 await until(()=>d.snap.ships.shipA.helmOccupantId==='A_0');
 all[0].send({type:'release_station'});
 await until(()=>d.snap.ships.shipA.helmOccupantId===null);
 all[1].send({type:'interact'});
 await until(()=>d.snap.ships.shipA.helmOccupantId==='A_1');
 for(const i of [0,4])all[i].send({type:'quick_comm',index:i});
 await until(()=>d.snap.teamMessages.length===2 && all.slice(0,8).every(c=>c.snap.teamMessages.length===1));
 for(const c of all.slice(0,8))assert.equal(c.snap.teamMessages[0].team,c.join.team);
 const priv=await connect('crew','A',0,'practice','PRACTICE');
 await until(()=>priv.snap);
 const list=await (await fetch('http://127.0.0.1:'+port+'/api/rooms')).json();
 assert.ok(!list.rooms.some(r=>r.roomId==='PRACTICE'));
 const other=await connect('crew','A',1,'match','PRACTICE');
 await until(()=>other.error);
 for(const c of all.slice(0,9))c.ws.close();
 await sleep(150);
 const fresh=await connect('crew','A',0);
 await until(()=>fresh.snap);
 assert.equal(fresh.snap.teamMessages.length,0);
 assert.ok(fresh.snap.matchElapsed<0.2);
});

test('empty seats never simulate, collide or claim stations in practice',()=>{
 const r=new RoomSimulation('TRAIN','practice');
 r.joinClient('one','crew','Sailor','A',3);
 for(let i=0;i<900;i++) r.step();
 assert.deepEqual(r.getSnapshotForClient('one').crew.map(c=>c.id),['A_3']);
 assert.equal(r.ships.shipB.helmOccupantId,null);
 assert.equal(r.ships.shipB.sailHeight,0);
 assert.equal(r.ships.shipA.pumpOccupantId,null);
 assert.equal(r.projectiles.length,0);
 for(const i of [0,1,2,3]){
   r.switchPracticeCrew('one',i);
   assert.deepEqual(r.crew.map(c=>c.id),['A_'+i]);
 }
 r.resetMatch();
 assert.deepEqual(r.crew.map(c=>c.id),['A_3']);
 r.leaveClient('one');
 assert.equal(r.crew.length,0);
});

test('Director alone and one-sided rooms wait. Losing a team pauses until replacement',()=>{
 const r=new RoomSimulation('LAN','match');
 r.joinClient('d','director','Host');
 r.handleDirectorAction('d','start_match');
 r.step();
 assert.equal(r.crew.length,0);
 assert.equal(r.phase,'lobby');
 r.joinClient('a','crew','One','A',0);
 r.handleInteract('a');
 r.step();
 assert.equal(r.ships.shipA.helmOccupantId,null);
 assert.equal(r.matchElapsed,0);
 r.joinClient('b','crew','Two','B',3);
 runTicks(r,300);
 r.handleInteract('a');
 r.step();
 assert.equal(r.ships.shipA.helmOccupantId,'A_0');
 const t=r.matchElapsed;
 r.leaveClient('a');
 assert.equal(r.phase,'lobby');
 assert.equal(r.ships.shipA.helmOccupantId,null);
 for(let i=0;i<150;i++)r.step();
 assert.equal(r.matchElapsed,t);
 assert.deepEqual(r.getSnapshotForClient('d').crew.map(c=>c.id),['B_3']);
 r.joinClient('replacement','crew','New','A',0);
 r.handleInteract('replacement');
 r.step();
 assert.ok(r.matchElapsed>t);
 assert.equal(r.ships.shipA.helmOccupantId,'A_0');
 r.resetMatch();
 assert.deepEqual(r.crew.map(c=>c.id),['B_3','A_0']);
 assert.equal(r.crew[1].playerName,'New');
});

test('leaving with wood returns a plank and frees exactly one slot',()=>{
 const r=new RoomSimulation('LAN','match');
 r.joinClient('one','crew','First','A',1);
 r.joinClient('two','crew','Second','A',1);
 r.joinClient('other','crew','Other','B',2);
 runTicks(r,300);
 const ship=r.ships.shipA,stock=ship.plankStock;
 Object.assign(r.crew[0],PLANK_RACKS[0]);
 r.handleInteract('one');
 assert.equal(ship.plankStock,stock-1);
 r.leaveClient('one');
 assert.equal(ship.plankStock,stock);
 assert.equal(r.crew.length,2);
 assert.equal(r.phase,'playing');
 assert.equal(r.joinClient('new','crew','Third','A',1).crewId,'A_1');
 assert.equal(r.crew.find(c=>c.id==='A_1').carryingPlank,false);
});

test('host creates room, viewer cannot control weather or restart, admin seat reopens', {timeout:12000}, async t=>{
 const port=32000+Math.floor(Math.random()*15000);
 const server=spawn(process.execPath,['server.ts','--production'],{env:{...process.env,PORT:String(port)}});
 const sockets=[];
 t.after(()=>{sockets.forEach(s=>s.terminate());server.kill()});
 await once(server.stdout,'data');
 async function join(host){
   const s=new WebSocket('ws://127.0.0.1:'+port+'/ws');
   sockets.push(s);
   await once(s,'open');
   s.on('message',data=>{
     const packet=JSON.parse(data);
     if(packet.snapshot)s.state=packet.snapshot;
     else s.reply=packet;
   });
   s.send(JSON.stringify({type:'join',role:'director',host,mode:'match',roomId:'CAMERA',playerName:'Director'}));
   await until(()=>s.reply);return s;
 }
 async function until(fn){for(let i=0;i<100;i++){if(fn())return;await sleep(20)}assert.fail('state timeout '+fn)}
 const director=await join(true),viewer=await join(false),second=await join(true);
 assert.equal(director.reply.admin,true);
 assert.match(director.extensions,/permessage-deflate/);
 director.send(JSON.stringify({type:'ping',at:123}));
 await until(()=>director.reply.type==='pong');
 assert.equal(director.reply.at,123);
 assert.equal(viewer.reply.admin,false);
 assert.equal(second.reply.type,'error');
 await until(()=>viewer.state?.hasAdmin);
 assert.equal(viewer.state.crew.length,0);
 const weather=(who,weather)=>who.send(JSON.stringify({type:'director_action',action:'set_weather',weather}));
 weather(director,'storm');
 await until(()=>viewer.state.weatherMode==='storm');
 weather(viewer,'clear');
 await sleep(150);
 assert.equal(director.state.weatherMode,'storm');
 director.close();
 await until(()=>!viewer.state.hasAdmin);
 const next=await join(true);
 assert.equal(next.reply.admin,true);
});

test('plank transfer needs a reachable teammate, preserves stock, excludes opponents',()=>{
 const r=new RoomSimulation('TEST','match');
 for(const [k,team,i] of [['a','A',0],['b','A',1],['c','B',0]])r.joinClient(k,'crew',k,team,i);
 runTicks(r,300);
 const [a,b,c]=r.crew;
 Object.assign(a,PLANK_RACKS[0]);r.handleInteract('a');
 const before=r.ships.shipA.plankStock;
 Object.assign(c,PLANK_RACKS[0],{location:'shipA'});
 r.passPlank('a',c.id);r.passPlank('a',b.id);
 assert.ok(a.carryingPlank&&!c.carryingPlank&&!b.carryingPlank);
 Object.assign(b,PLANK_RACKS[0]);b.x-=1;
 r.passPlank('a',b.id);
 assert.ok(!a.carryingPlank&&b.carryingPlank);
 assert.equal(r.ships.shipA.plankStock,before);
 assert.equal(r.getSnapshotForClient('c').teamMessages.length,0);
});

test('sprint depletes stamina and resting restores it',()=>{
 const r=new RoomSimulation('TRAIN','practice');
 r.joinClient('a','crew','One','A',0);
 r.handleInput('a',{sprint:true,moveForward:1,yaw:0,pitch:0});
 for(let i=0;i<260;i++)r.step();
 assert.ok(r.crew[0].tired&&!r.crew[0].isSprinting);
 r.handleInput('a',{sprint:false,moveForward:0,yaw:0,pitch:0});
 for(let i=0;i<420;i++)r.step();
 assert.equal(r.crew[0].stamina,100);
 assert.ok(!r.crew[0].tired);
});

test('only the host can reset an active duel and the crew stays connected',()=>{
 const room=new RoomSimulation('RESET','match');
 room.joinClient('host','director','Host',undefined,undefined,true);
 room.joinClient('viewer','director','Viewer');
 room.joinClient('red','crew','Red','A',0);
 room.joinClient('blue','crew','Blue','B',0);
 room.handleDirectorAction('host','start_match');runTicks(room,300);
 for(let i=0;i<30;i++)room.step();
 const elapsed=room.matchElapsed;
 assert.ok(elapsed>0);
 for(const id of ['viewer','red','blue']){
   room.handleDirectorAction(id,'reset_match');
   assert.equal(room.matchElapsed,elapsed);
 }
 room.handleDirectorAction('host','reset_match');
 assert.equal(room.matchElapsed,0);
 assert.equal(room.crew.length,2);
 assert.equal(room.phase,'lobby');
 assert.equal(room.getSnapshotForClient('host').countdown,null);
});

function duel(){
 const r=new RoomSimulation('DECK','match');
 for(const [id,team,i] of [['red','A',0],['blue','B',0],['medic','B',1]])r.joinClient(id,'crew',id,team,i);
 runTicks(r,300);
 const [a,b,c]=r.crew;
 Object.assign(a,{location:'shipB',x:0,z:2,y:1.15,yaw:0,boardingTargetShip:'shipB'});
 Object.assign(b,{x:0,z:.6,y:1.15});
 return {r,a,b,c,ship:r.ships.shipB};
}
function runTicks(r,n){for(let i=0;i<n;i++)r.step()}
test('boarding scenario uses jump input without spawning a rival',()=>{
 const r=new RoomSimulation('TRAIN','practice');r.joinClient('a','crew','One','A',0);
 r.handlePracticeAction('a','board');
 r.handleInput('a',{yaw:-Math.PI/2,moveForward:1,jump:true});runTicks(r,12);
 assert.equal(r.crew[0].location,'shipB');assert.equal(r.crew.length,1);
});
test('guard blocks, spam has no effect, defeat releases controls and a teammate revives',()=>{
 const {r,a,b,c,ship}=duel();
 r.brawl('blue','guard');r.brawl('red','strike');assert.equal(b.hp,100);
 runTicks(r,34);
 for(let i=1;i<=4;i++){
   r.brawl('red','strike');r.brawl('red','strike');
   assert.equal(b.hp,100-i*25);runTicks(r,24);
 }
 assert.ok(b.down>0);r.brawl('blue','strike');assert.equal(a.hp,100);
 Object.assign(c,{x:1.1,y:1.15,z:.6});
 r.handleInteract('medic');assert.equal(b.down,0);assert.equal(b.hp,50);
 assert.equal(ship.stores.medicine,4);r.brawl('red','strike');assert.equal(b.hp,50);
});
test('no cross-deck hits or friendly fire, respawn restores own deck',()=>{
 const {r,a,b,c}=duel();
 Object.assign(b,{y:-1.65});r.brawl('red','strike');assert.equal(b.hp,100);
 Object.assign(c,{x:0,z:1.8,y:-1.65});r.brawl('medic','strike');assert.equal(b.hp,100);
 Object.assign(a,{hp:0,down:.1});runTicks(r,6);
 assert.equal(a.hp,100);assert.equal(a.location,'shipA');assert.equal(a.playerName,'red');
});
test('sabotage takes time, movement cancels it and repeated presses are rate limited',()=>{
 const {r,a,ship}=duel();
 Object.assign(a,{y:-1.65,z:1});
 r.handleInteract('red');runTicks(r,30);assert.equal(ship.leaks.length,0);
 r.handleInput('red',{moveForward:1,yaw:0});runTicks(r,6);assert.equal(a.work,0);
 r.handleInput('red',{moveForward:0,yaw:0});runTicks(r,10);
 r.handleInteract('red');runTicks(r,123);
 assert.equal(ship.leaks.length,1);
 for(let i=0;i<30;i++)r.handleInteract('red');
 assert.equal(a.work,0);assert.ok(a.rest>0);
});
test('defended helm stalls capture, taking it wins, rematch clears claim',()=>{
 const {r,a,b,c,ship}=duel();
 Object.assign(a,{x:0,z:12,y:2.45});runTicks(r,320);assert.equal(ship.stores.claim,0);
 for(const p of [b,c])Object.assign(p,{x:2,z:2,y:1.15});
 runTicks(r,305);assert.equal(r.winner,'A');assert.equal(r.phase,'ended');
 r.resetMatch();assert.equal(r.ships.shipB.stores.claim,0);assert.equal(r.phase,'lobby');runTicks(r,300);assert.equal(r.phase,'playing');
});
test('interior route, health, lamp, cargo delivery and stair traversal',()=>{
 const r=new RoomSimulation('TRAIN','practice');r.joinClient('one','crew','One','A',0);
 r.handlePracticeAction('one','tour');
 const c=r.crew[0],bag=r.ships.shipA.stores;
 Object.assign(c,{x:-1.25,z:.6});r.handleInteract('one');r.handleInteract('one');
 assert.equal(c.hp,100);assert.equal(bag.medicine,4);
 c.x=1.25;r.handleInteract('one');assert.equal(c.station,'none');
 c.z=-4.9;r.handleInteract('one');assert.equal(bag.oil,2);
 c.x=-1.25;r.handleInteract('one');assert.equal(bag.reserve,2);assert.ok(c.crate);
 assert.equal(bag.rounds,36);
 c.x=0;r.handleInput('one',{moveForward:-1,yaw:0});
 for(let i=0;i<400&&c.z<8;i++)r.step();
 assert.ok(c.z>=8&&c.y>=1.15);
 r.handleInput('one',{moveRight:-1,yaw:0});runTicks(r,25);
 r.handleInput('one',{moveForward:1,yaw:0});runTicks(r,26);
 assert.ok(c.y>=1);r.handleInteract('one');assert.ok(!c.crate);
 assert.equal(bag.rounds,44);assert.equal(bag.powder,44);assert.equal(r.ships.shipA.plankStock,33);
});
test('cargo handoff, disconnect and flood leave a consistent stock',()=>{
 const {r,b,c,ship}=duel();
 Object.assign(b,{x:-1.3,y:-1.65,z:-4.9});r.handleInteract('blue');
 Object.assign(c,{x:0,y:-1.65,z:-4.9});r.passPlank('blue',c.id);
 assert.ok(c.crate&&!b.crate);r.leaveClient('medic');assert.equal(ship.stores.reserve,3);
 ship.bilgeWater=36;runTicks(r,606);assert.equal(ship.stores.reserve,2);
});

test('LAN honors team and slot preferences, falls back within team, then across teams, then spectator', {timeout:15000},async t=>{
 const port=32000+Math.floor(Math.random()*15000);
 const server=spawn(process.execPath,['server.ts','--production'],{env:{...process.env,PORT:String(port)}});
 const all=[];
 t.after(()=>{all.forEach(s=>s.terminate());server.kill()});
 await once(server.stdout,'data');
 for(const id of ['B_2','B_0','B_1','B_3','A_0','A_1','A_2','A_3',null]){
   const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws');all.push(ws);
   await once(ws,'open');
   const reply=once(ws,'message');
   ws.send(JSON.stringify({type:'join',role:'crew',team:'B',slotIndex:2,roomId:'SEATS',mode:'match',playerName:'Test'}));
   const msg=JSON.parse((await reply)[0]);
   assert.equal(msg.type,'joined');assert.equal(msg.crewId,id);
   assert.equal(msg.role,id?'crew':'director');assert.ok(!msg.admin);
 }
 const list=await (await fetch('http://127.0.0.1:'+port+'/api/rooms')).json();
 const room=list.rooms.find(r=>r.roomId==='SEATS');
 assert.equal(room.players,8);assert.deepEqual(room.occupied.B.sort(),[0,1,2,3]);
});

test('open cargo passage and former galley lane have no invisible collision',()=>{
 const r=new RoomSimulation('PASS','practice');
 r.joinClient('a','crew','One','A',0);
 r.handlePracticeAction('a','tour');
 const c=r.crew[0];
 Object.assign(c,{x:2.49,z:2.35});
 r.handleInput('a',{moveForward:1,yaw:0});
 runTicks(r,48);assert.ok(c.z< -2.65&&c.x>2.44);
 Object.assign(c,{x:-2.1,y:1.15,z:7,vz:0});
 runTicks(r,23);assert.ok(c.z<4.65&&c.x===-2.1);
});

import {mood,Score} from '../src/game/score.ts';
test('music layers respond to distance, action, boarding and the end of a duel',()=>{
 const s={phase:'lobby',ships:{shipA:{x:0,z:0,team:'A'},shipB:{x:80,z:0,team:'B'}},crew:[],projectiles:[],soundEvents:[],stormIntensity:0};
 assert.equal(mood(s),0);
 s.phase='playing';
 assert.equal(mood(s),0);
 s.ships.shipB.x=40;
 assert.equal(mood(s),1);
 s.soundEvents.push({kind:'hit'});
 assert.equal(mood(s),2);
 s.crew.push({location:'shipB',team:'A'});
 assert.equal(mood(s),3);
 s.phase='ended';
 assert.equal(mood(s),4);
});
test('brief gaps in combat do not restart the music or drop its intensity',()=>{
 const ctx={currentTime:1};
 const prev=globalThis.window;
 globalThis.window={setInterval:()=>1,clearInterval:()=>{}};
 try{
   const score=new Score(ctx,{});
   const room=new RoomSimulation('MUSIC','practice');
   room.joinClient('solo','crew','One','A',0);
   const s=room.getSnapshotForClient('solo');
   s.soundEvents=[{kind:'ram'}];
   score.update(s);
   s.soundEvents=[];
   ctx.currentTime=3;score.update(s);assert.equal(score.level,2);
   ctx.currentTime=7;score.update(s);assert.ok(score.level<2);
   score.update(null);assert.equal(score.level,-1);
 }finally{if(prev===undefined)delete globalThis.window;else globalThis.window=prev}
});

test('free lobby movement and team chat without ship motion, boarding or station access',()=>{
 const r=new RoomSimulation('WAIT','match');
 r.joinClient('a','crew','A','A',0);
 const c=r.crew[0],start=c.z,ships=structuredClone(r.ships);
 r.handleInteract('a');
 r.handleInput('a',{moveForward:1,sprint:true,yaw:0,pitch:0,actionHold:true});
 runTicks(r,20);
 assert.ok(c.z<start-1);
 assert.equal(c.station,'none');
 assert.equal(r.matchElapsed,0);
 assert.deepEqual(r.ships,ships);
 r.handleQuickComm('a',0);
 assert.equal(r.getSnapshotForClient('a').teamMessages.length,1);
 Object.assign(c,{x:3.8,z:0,y:1.15,isGrounded:true});
 r.handleInput('a',{moveRight:1,jump:true});
 runTicks(r,35);
 assert.equal(c.location,'shipA');
 assert.equal(r.getSnapshotForClient('a').countdown,null);
});
test('countdown cancels if a team empties, restarts cleanly and preserves positions',()=>{
 const r=new RoomSimulation('AUTO','match');
 r.joinClient('a','crew','A','A',0);
 r.joinClient('b','crew','B','B',1);
 const snap=()=>r.getSnapshotForClient('a');
 assert.equal(snap().countdown,10);
 runTicks(r,60);assert.equal(snap().countdown,8);
 r.leaveClient('b');runTicks(r,320);
 assert.equal(snap().countdown,null);assert.equal(r.phase,'lobby');
 r.joinClient('b','crew','B','B',1);
 runTicks(r,299);assert.equal(snap().countdown,1);
 const a=r.crew[0],before=a.z;
 a.stamina=15;r.step();
 assert.equal(r.phase,'playing');assert.equal(a.z,before);assert.equal(a.stamina,100);
 assert.equal(r.matchElapsed,0);
 r.step();assert.ok(r.matchElapsed>0);
 r.leaveClient('b');assert.ok(snap().paused);
 r.handleInput('a',{moveForward:1});runTicks(r,20);assert.equal(a.z,before);
});
test('admin controls countdown, spectators cannot start and duplicate starts do not restart it',()=>{
 const r=new RoomSimulation('ADMIN','match');
 r.joinClient('host','director','Host',undefined,undefined,true);
 r.joinClient('watch','director','Viewer');
 r.joinClient('a','crew','A','A',0);
 const start=id=>r.handleDirectorAction(id,'start_match');
 const clock=()=>r.getSnapshotForClient('a').countdown;
 start('host');assert.equal(clock(),null);
 r.joinClient('b','crew','B','B',0);
 start('watch');start('a');runTicks(r,400);
 assert.equal(clock(),null);assert.equal(r.phase,'lobby');
 start('host');runTicks(r,30);start('host');assert.equal(clock(),9);
 runTicks(r,270);assert.equal(r.phase,'playing');
 r.resetMatch();assert.equal(clock(),null);
 r.leaveClient('host');assert.equal(clock(),10);
});
test('waiting crew can walk from spawn into the hold and return via the stairs',()=>{
 const r=new RoomSimulation('STAIRS','match');
 r.joinClient('p','crew','Crew','A',0);
 const walk=(ticks,moveForward,moveRight)=>{
   r.handleInput('p',{moveForward,moveRight,yaw:0});
   runTicks(r,ticks);
 };
 walk(41,1,0);walk(12,0,1);walk(51,1,0);
 assert.equal(r.crew[0].y,-1.65);
 walk(66,-1,0);
 assert.ok(r.crew[0].y>=1.15);
 assert.equal(r.matchElapsed,0);
});

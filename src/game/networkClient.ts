import type {
  ClientInputPacket,
  ClientToServerMessage,
  RoomMode,
  RoomSnapshot,
  ServerToClientMessage,
  TeamId,
  WeatherMode,
} from '../shared/types.ts';

export interface JoinParams {
  host?:boolean;
  roomId: string;
  mode: RoomMode;
  role: 'crew' | 'director';
  team?: TeamId;
  slotIndex?: number;
  playerName: string;
}

export interface SessionAssignment {
  admin?:boolean;
  clientId: string;
  roomId: string;
  mode: RoomMode;
  role: 'crew' | 'director';
  crewId: string | null;
  team: TeamId | null;
}

export interface NetworkCallbacks {
  onStatus: (status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting') => void;
  onJoined: (assignment: SessionAssignment) => void;
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onError: (message: string) => void;
}

import {startSolo} from './solo.ts';
export class NetworkClient {
  private solo: ReturnType<typeof startSolo> | null = null;
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private lastJoin: JoinParams | null = null;
  private reconnectTimer: number | null = null;
  private shouldReconnect = false;
  public ping:number|null=null;
  private lastPing=-Infinity;
  private inputSeq = 1;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  public connectAndJoin(params: JoinParams): void {
    if(window.OAK_SOLO){
      this.solo?.close();
      this.solo=startSolo(params,this.callbacks);
      return;
    }
    this.lastJoin = params;
    this.shouldReconnect = true;
    this.openSocket();
  }

  private openSocket(): void {
    this.clearReconnect();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.callbacks.onStatus('connecting');

    const ws = new WebSocket(url);
    this.ws = ws;this.lastPing=-Infinity;this.ping=null;

    ws.onopen = () => {
      this.callbacks.onStatus('connected');
      if (this.lastJoin) {
        this.send({
          type: 'join',
          host: this.lastJoin.host,
          roomId: this.lastJoin.roomId,
          mode: this.lastJoin.mode,
          role: this.lastJoin.role,
          team: this.lastJoin.team,
          slotIndex: this.lastJoin.slotIndex,
          playerName: this.lastJoin.playerName,
        });
      }
    };

    ws.onmessage = (ev) => {
      let msg: ServerToClientMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      if(msg.type==='pong'){
        this.ping=Math.round(performance.now()-msg.at);return;
      }
      if (msg.type === 'joined') {
        this.callbacks.onJoined({
          clientId: msg.clientId,
          admin: msg.admin,
          roomId: msg.roomId,
          mode: msg.mode,
          role: msg.role,
          crewId: msg.crewId,
          team: msg.team,
        });
      } else if (msg.type === 'snapshot') {
        const now=performance.now();
        if(now-this.lastPing>=3000){
          this.lastPing=now;this.send({type:'ping',at:now});
        }
        this.callbacks.onSnapshot(msg.snapshot);
      } else if (msg.type === 'error') {
        this.disconnect();
        this.callbacks.onError(msg.message);
      }
    };

    ws.onclose = () => {
      if (this.shouldReconnect && this.lastJoin) {
        this.callbacks.onStatus('reconnecting');
        this.reconnectTimer = window.setTimeout(() => {
          this.openSocket();
        }, 1200);
      } else {
        this.callbacks.onStatus('disconnected');
      }
    };

    ws.onerror = () => {
      // Handled smoothly by onclose reconnect flow
    };
  }

  public disconnect(): void {
    this.solo?.close();
    this.solo=null;
    this.shouldReconnect = false;
    this.lastJoin = null;
    this.clearReconnect();
    if (this.ws) {
      this.ws.onclose = this.ws.onmessage = this.ws.onopen = null;
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatus('disconnected');
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private send(msg: ClientToServerMessage): void {
    if(this.solo) return this.solo.send(msg);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public sendInput(input: Omit<ClientInputPacket, 'seq'>): void {
    this.send({
      type: 'input',
      input: {
        ...input,
        seq: this.inputSeq++,
      },
    });
  }

  public brawl(move:"strike"|"guard"){this.send({type:"brawl",move})}
  public passPlank(recipient:string){this.send({type:'pass_plank',recipient})}

  public sendInteract(): void {
    this.send({ type: 'interact' });
  }

  public sendReleaseStation(): void {
    this.send({ type: 'release_station' });
  }

  public sendFireOrPump(): void {
    this.send({ type: 'fire_or_pump' });
  }

  public sendQuickComm(index: number): void {
    this.send({ type: 'quick_comm', index });
  }

  public sendSwitchPracticeCrew(slotIndex: number): void {
    this.send({ type: 'switch_practice_crew', slotIndex });
  }

  public sendPracticeAction(action: 'tour' | 'board' | 'toggle_roll' | 'spawn_leak' | 'reset_ship' | 'cycle_weather'): void {
    this.send({ type: 'practice_action', action });
  }

  public sendDirectorAction(action: 'set_weather' | 'reset_match' | 'start_match', weather?: WeatherMode): void {
    this.send({ type: 'director_action', action, weather });
  }
}

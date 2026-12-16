import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { RoomSimulation, TICK_DT } from './src/server/simulation.ts';
import type {
  ClientToServerMessage,
  RoomMode,
  RoomSummary,
  ServerToClientMessage,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--production');

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomId: string | null;
  msgWindowStart: number;
  msgCount: number;
  lastCommAt: number;
}

const MAX_ROOMS = 32;
const MAX_WS_MSGS_PER_SEC = 100;
const VALID_MODES = new Set<RoomMode>(['match', 'practice']);
const VALID_ROLES = new Set(['crew', 'director']);
const VALID_TEAMS = new Set(['A', 'B']);
const VALID_WEATHERS = new Set(['clear', 'overcast', 'storm', 'dynamic']);
const VALID_PRACTICE_ACTIONS = new Set(['tour','board','toggle_roll', 'spawn_leak', 'reset_ship', 'cycle_weather']);
const VALID_DIRECTOR_ACTIONS = new Set(['set_weather', 'reset_match', 'start_match']);

const rooms = new Map<string, RoomSimulation>();
const clients = new Map<string, ConnectedClient>();
let clientSeq = 1;

// Pre-create the default LAN match room so players can jump right in
rooms.set('DUEL-01', new RoomSimulation('DUEL-01', 'match'));

function cleanupRoomIfEmpty(roomId: string | null): void {
  if (!roomId) return;
  const room = rooms.get(roomId);
  if (room && room.getClientCount() === 0) {
    if (roomId === 'DUEL-01') rooms.set(roomId, new RoomSimulation(roomId, 'match'));
    else rooms.delete(roomId);
  }
}

function getOrCreateRoom(roomId: string, mode: RoomMode): RoomSimulation | null {
  const cleanId =
    roomId
      .toUpperCase()
      .replace(/[^A-Z0-9-_]/g, '')
      .slice(0, 16) || (mode === 'practice' ? `LATIHAN-${clientSeq}` : 'DUEL-01');

  let room = rooms.get(cleanId);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      return null;
    }
    room = new RoomSimulation(cleanId, mode);
    rooms.set(cleanId, room);
  }
  return room;
}

function sendJson(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, clients: clients.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = [];
    for (const room of rooms.values()) {
      // Hide empty private practice rooms from public match listing
      if (room.mode === 'practice') continue;
      list.push({
        roomId: room.roomId,
        mode: room.mode,
        phase: room.phase,
        players: room.crew.length,
        occupied: {
          A:room.crew.filter(c=>c.team==='A').map(c=>c.slotIndex),
          B:room.crew.filter(c=>c.team==='B').map(c=>c.slotIndex)
        },
        hasAdmin: room.hasAdmin(),
        directorConnected: room.isDirectorConnected(),
      });
    }
    res.json({ rooms: list });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws',
    perMessageDeflate:{threshold:512,serverNoContextTakeover:true,clientNoContextTakeover:true,
      concurrencyLimit:4,zlibDeflateOptions:{level:2,memLevel:5}},
    maxPayload: 8 * 1024 });

  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err.message);
  });

  wss.on('connection', (ws) => {
    const clientId = `cli_${clientSeq++}`;
    const client: ConnectedClient = {
      id: clientId,
      ws,
      roomId: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
      lastCommAt: 0,
    };
    clients.set(clientId, client);

    ws.on('error', () => {
      // Prevent unhandled socket errors (e.g. maxPayload exceeded / abrupt TCP reset) from crashing the server
      ws.terminate();
    });

    ws.on('message', (raw) => {
      // Lightweight per-client sliding-window rate guard
      const now = Date.now();
      if (now - client.msgWindowStart >= 1000) {
        client.msgWindowStart = now;
        client.msgCount = 0;
      }
      client.msgCount += 1;
      if (client.msgCount > MAX_WS_MSGS_PER_SEC) {
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || typeof (parsed as Record<string, unknown>).type !== 'string') {
        return;
      }
      const msg = parsed as ClientToServerMessage;

      if (msg.type === 'join') {
        const rawRoomId = typeof msg.roomId === 'string' ? msg.roomId : 'DUEL-01';
        const rawMode: RoomMode = VALID_MODES.has(msg.mode) ? msg.mode : 'match';
        const rawRole: 'crew' | 'director' = VALID_ROLES.has(msg.role) ? msg.role : 'crew';
        const rawPlayerName = typeof msg.playerName === 'string' ? msg.playerName : 'Pelaut';
        const rawTeam = msg.team && VALID_TEAMS.has(msg.team) ? msg.team : undefined;
        const rawSlot =
          typeof msg.slotIndex === 'number' && Number.isInteger(msg.slotIndex) && msg.slotIndex >= 0 && msg.slotIndex <= 3
            ? msg.slotIndex
            : undefined;

        // Leave previous room cleanly & free it if now empty
        if (client.roomId) {
          const prevId = client.roomId;
          rooms.get(prevId)?.leaveClient(clientId);
          client.roomId = null;
          cleanupRoomIfEmpty(prevId);
        }

        const host = rawRole === 'director' && msg.host === true;
        if (rawRole === 'director' && !host && !rooms.has(rawRoomId.toUpperCase().trim())) {
          sendJson(ws,{type:'error',message:'Ruang belum dibuat. Periksa kode atau pilih Buat Ruang.'});
          return;
        }
        const room = getOrCreateRoom(rawRoomId, rawMode);
        if (!room) {
          sendJson(ws, { type: 'error', message: 'Batas jumlah ruang permainan tercapai. Silakan gabung ruang yang tersedia.' });
          return;
        }

        if (room.mode !== rawMode || (room.mode === 'practice' && room.getClientCount())) {
          sendJson(ws, { type: 'error', message: 'Ruang ini privat atau berbeda mode. Pilih ruang lain.' });
          return;
        }
        if (host && room.hasAdmin()) {
          sendJson(ws,{type:'error',message:'Admin sudah aktif. Pilih Tonton atau gunakan kode lain.'});
          return;
        }
        const assignment = room.joinClient(clientId, rawRole, rawPlayerName, rawTeam, rawSlot, host);
        client.roomId = room.roomId;

        sendJson(ws, {
          type: 'joined',
          clientId,
          roomId: room.roomId,
          mode: room.mode,
          role: assignment.role,
          admin:room.isAdmin(clientId),
          crewId: assignment.crewId,
          team: assignment.team,
        });
        sendJson(ws, {
          type: 'snapshot',
          snapshot: room.getSnapshotForClient(clientId),
        });
        return;
      }

      if (!client.roomId) return;
      const room = rooms.get(client.roomId);
      if (!room) return;

      switch (msg.type) {
        case 'ping':
          if(Number.isFinite(msg.at))sendJson(ws,{type:'pong',at:msg.at});
          break;
        case 'input':
          if (msg.input && typeof msg.input === 'object') {
            room.handleInput(clientId, msg.input);
          }
          break;
        case 'brawl': if(msg.move==='strike'||msg.move==='guard')room.brawl(clientId,msg.move);break;
        case 'pass_plank':
          if(typeof msg.recipient==='string')room.passPlank(clientId,msg.recipient);
          break;
        case 'interact':
          room.handleInteract(clientId);
          break;
        case 'release_station':
          room.handleReleaseStation(clientId);
          break;
        case 'fire_or_pump':
          room.handleFireOrPump(clientId);
          break;
        case 'quick_comm':
          if (typeof msg.index === 'number' && Number.isInteger(msg.index) && now - client.lastCommAt >= 600) {
            client.lastCommAt = now;
            room.handleQuickComm(clientId, msg.index);
          }
          break;
        case 'switch_practice_crew': {
          if (typeof msg.slotIndex !== 'number' || !Number.isInteger(msg.slotIndex)) break;
          const nextCrewId = room.switchPracticeCrew(clientId, msg.slotIndex);
          if (nextCrewId) {
            sendJson(ws, {
              type: 'joined',
              clientId,
              roomId: room.roomId,
              mode: room.mode,
              role: 'crew',
              crewId: nextCrewId,
              team: 'A',
            });
          }
          break;
        }
        case 'practice_action':
          if (typeof msg.action === 'string' && VALID_PRACTICE_ACTIONS.has(msg.action)) {
            room.handlePracticeAction(clientId, msg.action);
          }
          break;
        case 'director_action':
          if (typeof msg.action === 'string' && VALID_DIRECTOR_ACTIONS.has(msg.action)) {
            const safeWeather = msg.weather && VALID_WEATHERS.has(msg.weather) ? msg.weather : undefined;
            room.handleDirectorAction(clientId, msg.action, safeWeather);
          }
          break;
      }
    });

    ws.on('close', () => {
      if (client.roomId) {
        const prevId = client.roomId;
        rooms.get(prevId)?.leaveClient(clientId);
        client.roomId = null;
        cleanupRoomIfEmpty(prevId);
      }
      clients.delete(clientId);
    });
  });

  // Authoritative 30 Hz Fixed-Timestep Simulation Loop
  let lastTick = performance.now();
  let accumulator = 0;

  setInterval(() => {
    const now = performance.now();
    const elapsed = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    accumulator += elapsed;

    let stepped = false;
    while (accumulator >= TICK_DT) {
      for (const room of rooms.values()) {
        if (room.getClientCount() > 0) {
          room.step(TICK_DT);
        }
      }
      accumulator -= TICK_DT;
      stepped = true;
    }

    if (stepped) {
      // Serialize once per room and visibility group. Keep server physics at full precision.
      const packets = new Map<string, string>();
      for (const client of clients.values()) {
        if (!client.roomId) continue;
        const room = rooms.get(client.roomId);
        if (!room) continue;
        if (client.ws.readyState !== WebSocket.OPEN || client.ws.bufferedAmount > 65536) continue;
        const key = room.roomId + '/' + (room.getClientInfo(client.id)?.team ?? 'director');
        let packet = packets.get(key);
        if (!packet) {
          packet = JSON.stringify({type: 'snapshot', snapshot: room.getSnapshotForClient(client.id)},
            (_, v) => typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10000) / 10000 : v);
          packets.set(key, packet);
        }
        client.ws.send(packet);
      }
      for (const room of rooms.values()) {
        room.flushPendingSounds();
      }
    }
  }, 16);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`IRON & OAK server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start IRON & OAK server:', err);
  process.exit(1);
});

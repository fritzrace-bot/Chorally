import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { DEFAULT_MASS_SONGS, DEFAULT_SETLISTS } from './src/data/massSongs.ts';
import type {
  ClientEvent,
  ClientRole,
  ConnectedParticipant,
  LiveCue,
  RoomState,
  ServerEvent,
  Setlist,
  Song,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');

interface PersistedRoom {
  roomCode: string;
  songs: Song[];
  setlists: Setlist[];
  activeSetlistId: string;
  liveSongId: string;
  liveStanzaIndex: number;
  liveCue: LiveCue | null;
  directorPinHash?: string;
  updatedAt: string;
}

interface ClientMeta {
  ws: WebSocket;
  clientId: string;
  name: string;
  role: ClientRole;
  roomCode: string;
  joinedAt: string;
}

function normalizeRoomCode(raw: string | undefined): string {
  const cleaned = (raw || 'SUNDAY-MASS')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return cleaned || 'SUNDAY-MASS';
}

function hashPin(pin: string): string {
  return crypto.createHash('sha256').update(`canticle:${pin}`).digest('hex');
}

function cloneDefaultRoom(roomCode: string): PersistedRoom {
  const songs = structuredClone(DEFAULT_MASS_SONGS);
  const setlists = structuredClone(DEFAULT_SETLISTS);
  const firstSetlist = setlists[0];
  const firstSongId = firstSetlist?.items[0]?.songId || songs[0].id;
  return {
    roomCode,
    songs,
    setlists,
    activeSetlistId: firstSetlist.id,
    liveSongId: firstSongId,
    liveStanzaIndex: 0,
    liveCue: null,
    updatedAt: new Date().toISOString(),
  };
}

const rooms = new Map<string, PersistedRoom>();
const roomClients = new Map<string, Set<ClientMeta>>();

function loadPersistedRooms(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, PersistedRoom>;
    for (const [code, room] of Object.entries(parsed)) {
      if (room && Array.isArray(room.songs) && Array.isArray(room.setlists)) {
        rooms.set(normalizeRoomCode(code), room);
      }
    }
  } catch (err) {
    console.warn('[chorally] Could not load persisted rooms:', err);
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function schedulePersist(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const snapshot: Record<string, PersistedRoom> = {};
      for (const [code, room] of rooms.entries()) {
        snapshot[code] = room;
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(snapshot, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[chorally] Could not persist rooms:', err);
    }
  }, 400);
}

function getOrCreateRoom(rawCode: string): PersistedRoom {
  const code = normalizeRoomCode(rawCode);
  let room = rooms.get(code);
  if (!room) {
    room = cloneDefaultRoom(code);
    rooms.set(code, room);
    schedulePersist();
  }
  return room;
}

function getParticipants(roomCode: string): ConnectedParticipant[] {
  const clients = roomClients.get(roomCode);
  if (!clients) return [];
  const dedup = new Map<string, ConnectedParticipant>();
  for (const c of clients) {
    dedup.set(c.clientId, {
      clientId: c.clientId,
      name: c.name,
      role: c.role,
      joinedAt: c.joinedAt,
    });
  }
  return Array.from(dedup.values());
}

function serializeRoomState(room: PersistedRoom): RoomState {
  return {
    roomCode: room.roomCode,
    songs: room.songs,
    setlists: room.setlists,
    activeSetlistId: room.activeSetlistId,
    liveSongId: room.liveSongId,
    liveStanzaIndex: room.liveStanzaIndex,
    liveCue: room.liveCue,
    hasDirectorPin: Boolean(room.directorPinHash),
    updatedAt: room.updatedAt,
    participants: getParticipants(room.roomCode),
  };
}

function sendEvent(ws: WebSocket, event: ServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

function broadcastRoom(roomCode: string, event: ServerEvent): void {
  const clients = roomClients.get(roomCode);
  if (!clients) return;
  const payload = JSON.stringify(event);
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function broadcastPresence(roomCode: string): void {
  broadcastRoom(roomCode, {
    type: 'presence:updated',
    payload: {
      participants: getParticipants(roomCode),
    },
  });
}

function removeClientFromRoom(meta: ClientMeta): void {
  const set = roomClients.get(meta.roomCode);
  if (!set) return;
  set.delete(meta);
  if (set.size === 0) {
    roomClients.delete(meta.roomCode);
  } else {
    broadcastPresence(meta.roomCode);
  }
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

loadPersistedRooms();
getOrCreateRoom('SUNDAY-MASS');

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, timestamp: new Date().toISOString() });
  });

  app.get('/api/rooms/:roomCode', (req, res) => {
    const room = getOrCreateRoom(req.params.roomCode);
    res.json(serializeRoomState(room));
  });

  app.post('/api/rooms/:roomCode/pin', (req, res) => {
    const room = getOrCreateRoom(req.params.roomCode);
    const { action, pin, currentPin } = req.body as {
      action?: 'set' | 'verify' | 'clear';
      pin?: string;
      currentPin?: string;
    };

    if (action === 'verify') {
      if (!room.directorPinHash) {
        res.json({ verified: true });
        return;
      }
      const ok = typeof pin === 'string' && hashPin(pin.trim()) === room.directorPinHash;
      res.json({ verified: ok });
      return;
    }

    if (action === 'set') {
      const cleanPin = sanitizeText(pin, 12);
      if (cleanPin.length < 4) {
        res.status(400).json({ error: 'PIN must be at least 4 characters.' });
        return;
      }
      if (
        room.directorPinHash &&
        (!currentPin || hashPin(currentPin.trim()) !== room.directorPinHash)
      ) {
        res.status(403).json({ error: 'Current PIN is incorrect.' });
        return;
      }
      room.directorPinHash = hashPin(cleanPin);
      room.updatedAt = new Date().toISOString();
      schedulePersist();
      broadcastRoom(room.roomCode, {
        type: 'room:state',
        payload: serializeRoomState(room),
      });
      res.json({ ok: true, hasDirectorPin: true });
      return;
    }

    if (action === 'clear') {
      if (
        room.directorPinHash &&
        (!currentPin || hashPin(currentPin.trim()) !== room.directorPinHash)
      ) {
        res.status(403).json({ error: 'Current PIN is incorrect.' });
        return;
      }
      delete room.directorPinHash;
      room.updatedAt = new Date().toISOString();
      schedulePersist();
      broadcastRoom(room.roomCode, {
        type: 'room:state',
        payload: serializeRoomState(room),
      });
      res.json({ ok: true, hasDirectorPin: false });
      return;
    }

    res.status(400).json({ error: 'Invalid PIN action.' });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let meta: ClientMeta | null = null;

    ws.on('message', (raw) => {
      let event: ClientEvent;
      try {
        event = JSON.parse(raw.toString()) as ClientEvent;
      } catch {
        sendEvent(ws, { type: 'error', payload: { message: 'Malformed message.' } });
        return;
      }

      if (event.type === 'room:join') {
        const roomCode = normalizeRoomCode(event.payload.roomCode);
        const clientId = sanitizeText(event.payload.clientId, 64) || crypto.randomUUID();
        const name = sanitizeText(event.payload.name, 40) || 'Choir Member';
        const role: ClientRole = event.payload.role === 'director' ? 'director' : 'member';

        if (meta) {
          removeClientFromRoom(meta);
        }

        meta = {
          ws,
          clientId,
          name,
          role,
          roomCode,
          joinedAt: new Date().toISOString(),
        };

        let set = roomClients.get(roomCode);
        if (!set) {
          set = new Set();
          roomClients.set(roomCode, set);
        }
        set.add(meta);

        const room = getOrCreateRoom(roomCode);
        sendEvent(ws, {
          type: 'room:state',
          payload: serializeRoomState(room),
        });
        broadcastPresence(roomCode);
        return;
      }

      if (!meta) {
        sendEvent(ws, { type: 'error', payload: { message: 'Join a room first.' } });
        return;
      }

      const room = getOrCreateRoom(meta.roomCode);

      switch (event.type) {
        case 'role:update': {
          meta.role = event.payload.role === 'director' ? 'director' : 'member';
          meta.name = sanitizeText(event.payload.name, 40) || meta.name;
          broadcastPresence(meta.roomCode);
          break;
        }

        case 'director:push_live': {
          const song = room.songs.find((s) => s.id === event.payload.liveSongId);
          if (!song) return;
          const clampedStanza = Math.max(
            0,
            Math.min(Number(event.payload.liveStanzaIndex) || 0, Math.max(0, song.stanzas.length - 1))
          );
          room.liveSongId = song.id;
          room.liveStanzaIndex = clampedStanza;
          if (
            event.payload.activeSetlistId &&
            room.setlists.some((sl) => sl.id === event.payload.activeSetlistId)
          ) {
            room.activeSetlistId = event.payload.activeSetlistId;
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'live:updated',
            payload: {
              liveSongId: room.liveSongId,
              liveStanzaIndex: room.liveStanzaIndex,
              liveCue: room.liveCue,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'director:push_stanza': {
          const song = room.songs.find((s) => s.id === room.liveSongId);
          const maxIndex = song ? Math.max(0, song.stanzas.length - 1) : 0;
          room.liveStanzaIndex = Math.max(
            0,
            Math.min(Number(event.payload.liveStanzaIndex) || 0, maxIndex)
          );
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'live:updated',
            payload: {
              liveSongId: room.liveSongId,
              liveStanzaIndex: room.liveStanzaIndex,
              liveCue: room.liveCue,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'director:push_cue': {
          const text = event.payload.text ? sanitizeText(event.payload.text, 120) : '';
          room.liveCue = text
            ? {
                id: crypto.randomUUID(),
                text,
                issuedAt: new Date().toISOString(),
              }
            : null;
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'live:updated',
            payload: {
              liveSongId: room.liveSongId,
              liveStanzaIndex: room.liveStanzaIndex,
              liveCue: room.liveCue,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'director:set_active_setlist': {
          const setlist = room.setlists.find((sl) => sl.id === event.payload.activeSetlistId);
          if (!setlist) return;
          room.activeSetlistId = setlist.id;
          if (event.payload.pushFirstSong && setlist.items.length > 0) {
            const firstSong = room.songs.find((s) => s.id === setlist.items[0].songId);
            if (firstSong) {
              room.liveSongId = firstSong.id;
              room.liveStanzaIndex = 0;
            }
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'live:updated',
            payload: {
              liveSongId: room.liveSongId,
              liveStanzaIndex: room.liveStanzaIndex,
              liveCue: room.liveCue,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'setlist:save': {
          const incoming = event.payload.setlist;
          if (!incoming || !incoming.id || !incoming.name) return;
          const cleanSetlist: Setlist = {
            id: sanitizeText(incoming.id, 64),
            name: sanitizeText(incoming.name, 80),
            occasion: sanitizeText(incoming.occasion, 80),
            updatedAt: new Date().toISOString(),
            items: Array.isArray(incoming.items)
              ? incoming.items
                  .filter((item) => item && room.songs.some((s) => s.id === item.songId))
                  .map((item) => ({
                    id: sanitizeText(item.id, 64) || crypto.randomUUID(),
                    songId: item.songId,
                    partLabel: sanitizeText(item.partLabel, 40) || 'Hymn',
                    notes: item.notes ? sanitizeText(item.notes, 140) : undefined,
                  }))
              : [],
          };
          const idx = room.setlists.findIndex((sl) => sl.id === cleanSetlist.id);
          if (idx >= 0) {
            room.setlists[idx] = cleanSetlist;
          } else {
            room.setlists.push(cleanSetlist);
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'catalog:updated',
            payload: {
              songs: room.songs,
              setlists: room.setlists,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'setlist:delete': {
          if (room.setlists.length <= 1) return;
          room.setlists = room.setlists.filter((sl) => sl.id !== event.payload.setlistId);
          if (!room.setlists.some((sl) => sl.id === room.activeSetlistId)) {
            room.activeSetlistId = room.setlists[0].id;
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'catalog:updated',
            payload: {
              songs: room.songs,
              setlists: room.setlists,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'song:save': {
          const incoming = event.payload.song;
          if (!incoming || !incoming.id || !incoming.title || !Array.isArray(incoming.stanzas)) {
            return;
          }
          const cleanSong: Song = {
            id: sanitizeText(incoming.id, 80),
            title: sanitizeText(incoming.title, 100),
            category: incoming.category,
            pdfPage: incoming.pdfPage,
            keySignature: incoming.keySignature
              ? sanitizeText(incoming.keySignature, 24)
              : undefined,
            tempoNote: incoming.tempoNote ? sanitizeText(incoming.tempoNote, 60) : undefined,
            stanzas: incoming.stanzas
              .filter((st) => st && Array.isArray(st.lines) && st.lines.length > 0)
              .map((st, idx) => ({
                id: sanitizeText(st.id, 64) || `${incoming.id}-${idx + 1}`,
                label: st.label ? sanitizeText(st.label, 40) : undefined,
                isRefrain: Boolean(st.isRefrain),
                isDescant: Boolean(st.isDescant),
                lines: st.lines.map((l) => String(l).trim()).filter(Boolean),
              })),
          };
          if (cleanSong.stanzas.length === 0) return;

          const idx = room.songs.findIndex((s) => s.id === cleanSong.id);
          if (idx >= 0) {
            room.songs[idx] = cleanSong;
          } else {
            room.songs.push(cleanSong);
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'catalog:updated',
            payload: {
              songs: room.songs,
              setlists: room.setlists,
              activeSetlistId: room.activeSetlistId,
              updatedAt: room.updatedAt,
            },
          });
          break;
        }

        case 'song:delete': {
          if (room.songs.length <= 1) return;
          room.songs = room.songs.filter((s) => s.id !== event.payload.songId);
          room.setlists = room.setlists.map((sl) => ({
            ...sl,
            items: sl.items.filter((item) => item.songId !== event.payload.songId),
          }));
          if (room.liveSongId === event.payload.songId) {
            room.liveSongId = room.songs[0].id;
            room.liveStanzaIndex = 0;
          }
          room.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcastRoom(room.roomCode, {
            type: 'room:state',
            payload: serializeRoomState(room),
          });
          break;
        }
      }
    });

    ws.on('close', () => {
      if (meta) {
        removeClientFromRoom(meta);
        meta = null;
      }
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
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
    console.log(`[chorally] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[chorally] Failed to start server:', err);
  process.exit(1);
});

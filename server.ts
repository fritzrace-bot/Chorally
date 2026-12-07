import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientRole,
  ConnectedParticipant,
  PresenceClientEvent,
  PresenceServerEvent,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface PresenceClient {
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

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const roomClients = new Map<string, Set<PresenceClient>>();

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

function broadcastPresence(roomCode: string): void {
  const clients = roomClients.get(roomCode);
  if (!clients) return;
  const event: PresenceServerEvent = {
    type: 'presence:updated',
    payload: {
      participants: getParticipants(roomCode),
    },
  };
  const payload = JSON.stringify(event);
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function removeClient(meta: PresenceClient): void {
  const set = roomClients.get(meta.roomCode);
  if (!set) return;
  set.delete(meta);
  if (set.size === 0) {
    roomClients.delete(meta.roomCode);
  } else {
    broadcastPresence(meta.roomCode);
  }
}

async function startServer(): Promise<void> {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeRooms: roomClients.size,
      timestamp: new Date().toISOString(),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let meta: PresenceClient | null = null;

    ws.on('message', (raw) => {
      let event: PresenceClientEvent;
      try {
        event = JSON.parse(raw.toString()) as PresenceClientEvent;
      } catch {
        return;
      }

      if (event.type === 'presence:join') {
        const roomCode = normalizeRoomCode(event.payload.roomCode);
        const clientId = sanitizeText(event.payload.clientId, 64) || crypto.randomUUID();
        const name = sanitizeText(event.payload.name, 40) || 'Choir Member';
        const role: ClientRole = event.payload.role === 'director' ? 'director' : 'member';

        if (meta) {
          removeClient(meta);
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
        broadcastPresence(roomCode);
        return;
      }

      if (event.type === 'presence:update' && meta) {
        meta.name = sanitizeText(event.payload.name, 40) || meta.name;
        meta.role = event.payload.role === 'director' ? 'director' : 'member';
        broadcastPresence(meta.roomCode);
      }
    });

    ws.on('close', () => {
      if (meta) {
        removeClient(meta);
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

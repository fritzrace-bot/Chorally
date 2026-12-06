import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_MASS_SONGS, DEFAULT_SETLISTS } from '../data/massSongs';
import type {
  ClientEvent,
  ClientRole,
  RoomState,
  ServerEvent,
  Setlist,
  Song,
} from '../types';
import { useOnlineStatus } from './usePWAInstall';

export type SyncStatus = 'connected' | 'reconnecting' | 'offline';

const STORAGE_PREFIX = 'canticle_room_cache_v1:';
const IDENTITY_KEY = 'canticle_identity_v1';

interface StoredIdentity {
  clientId: string;
  name: string;
  role: ClientRole;
  roomCode: string;
}

function normalizeRoomCode(raw: string | null | undefined): string {
  const cleaned = (raw || 'SUNDAY-MASS')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return cleaned || 'SUNDAY-MASS';
}

function createFallbackRoomState(roomCode: string): RoomState {
  const firstSetlist = DEFAULT_SETLISTS[0];
  return {
    roomCode,
    songs: DEFAULT_MASS_SONGS,
    setlists: DEFAULT_SETLISTS,
    activeSetlistId: firstSetlist.id,
    liveSongId: firstSetlist.items[0]?.songId || DEFAULT_MASS_SONGS[0].id,
    liveStanzaIndex: 0,
    liveCue: null,
    hasDirectorPin: false,
    updatedAt: new Date().toISOString(),
    participants: [],
  };
}

function loadIdentity(): StoredIdentity {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  const urlRole = params.get('role');

  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
      return {
        clientId: parsed.clientId || crypto.randomUUID(),
        name: parsed.name || 'Choir Member',
        role:
          urlRole === 'director'
            ? 'director'
            : urlRole === 'member'
              ? 'member'
              : parsed.role === 'director'
                ? 'director'
                : 'member',
        roomCode: normalizeRoomCode(urlRoom || parsed.roomCode || 'SUNDAY-MASS'),
      };
    }
  } catch {
    // ignore storage read issues
  }

  return {
    clientId:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `client-${Math.random().toString(36).slice(2, 10)}`,
    name: 'Choir Member',
    role: urlRole === 'director' ? 'director' : 'member',
    roomCode: normalizeRoomCode(urlRoom || 'SUNDAY-MASS'),
  };
}

function loadCachedRoom(roomCode: string): { state: RoomState; cachedAt: string } {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${roomCode}`);
    if (raw) {
      const parsed = JSON.parse(raw) as { state: RoomState; cachedAt: string };
      if (parsed?.state?.songs?.length > 0 && parsed?.state?.setlists?.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore malformed cache
  }
  return {
    state: createFallbackRoomState(roomCode),
    cachedAt: new Date().toISOString(),
  };
}

function saveCachedRoom(roomCode: string, state: RoomState): string {
  const cachedAt = new Date().toISOString();
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${roomCode}`, JSON.stringify({ state, cachedAt }));
  } catch {
    // storage quota exceeded or private browsing
  }
  return cachedAt;
}

export function useChoirSync() {
  const isOnline = useOnlineStatus();
  const [identity, setIdentity] = useState<StoredIdentity>(() => loadIdentity());
  const initialCache = useRef(loadCachedRoom(identity.roomCode));

  const [roomState, setRoomState] = useState<RoomState>(initialCache.current.state);
  const [lastCachedAt, setLastCachedAt] = useState<string>(initialCache.current.cachedAt);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isOnline ? 'reconnecting' : 'offline');
  const [lastSyncEventId, setLastSyncEventId] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingQueueRef = useRef<ClientEvent[]>([]);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef<number>(0);
  const identityRef = useRef<StoredIdentity>(identity);
  identityRef.current = identity;

  // Persist identity & keep URL query param clean
  useEffect(() => {
    try {
      localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    } catch {
      // ignore
    }
    const url = new URL(window.location.href);
    if (url.searchParams.get('room') !== identity.roomCode) {
      url.searchParams.set('room', identity.roomCode);
      window.history.replaceState({}, '', url.toString());
    }
  }, [identity]);

  // Cache room state locally whenever it updates
  useEffect(() => {
    const timestamp = saveCachedRoom(roomState.roomCode, roomState);
    setLastCachedAt(timestamp);
  }, [roomState]);

  const sendSocketEvent = useCallback((event: ClientEvent) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(event));
    } else {
      // Keep only the latest live push / stanza events if offline
      if (event.type === 'director:push_live' || event.type === 'director:push_stanza') {
        pendingQueueRef.current = pendingQueueRef.current.filter(
          (queued) => queued.type !== event.type
        );
      }
      pendingQueueRef.current.push(event);
    }
  }, []);

  const refreshOfflineCache = useCallback(async (targetRoomCode?: string): Promise<boolean> => {
    const code = normalizeRoomCode(targetRoomCode || identityRef.current.roomCode);
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
        cache: 'no-store',
      });
      if (!response.ok) return false;
      const fresh = (await response.json()) as RoomState;
      setRoomState(fresh);
      const cachedAt = saveCachedRoom(code, fresh);
      setLastCachedAt(cachedAt);
      return true;
    } catch {
      return false;
    }
  }, []);

  // Real-time WebSocket connection lifecycle
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          retryCountRef.current = 0;
          setSyncStatus('connected');

          const current = identityRef.current;
          const joinEvent: ClientEvent = {
            type: 'room:join',
            payload: {
              roomCode: current.roomCode,
              clientId: current.clientId,
              name: current.name,
              role: current.role,
            },
          };
          ws.send(JSON.stringify(joinEvent));

          // Flush queued offline director actions
          if (pendingQueueRef.current.length > 0) {
            const toFlush = [...pendingQueueRef.current];
            pendingQueueRef.current = [];
            for (const queued of toFlush) {
              ws.send(JSON.stringify(queued));
            }
          }
        };

        ws.onmessage = (msg) => {
          let event: ServerEvent;
          try {
            event = JSON.parse(String(msg.data)) as ServerEvent;
          } catch {
            return;
          }

          switch (event.type) {
            case 'room:state':
              setRoomState(event.payload);
              setLastSyncEventId((n) => n + 1);
              break;
            case 'live:updated':
              setRoomState((prev) => ({
                ...prev,
                liveSongId: event.payload.liveSongId,
                liveStanzaIndex: event.payload.liveStanzaIndex,
                liveCue: event.payload.liveCue,
                activeSetlistId: event.payload.activeSetlistId,
                updatedAt: event.payload.updatedAt,
              }));
              setLastSyncEventId((n) => n + 1);
              break;
            case 'catalog:updated':
              setRoomState((prev) => ({
                ...prev,
                songs: event.payload.songs,
                setlists: event.payload.setlists,
                activeSetlistId: event.payload.activeSetlistId,
                updatedAt: event.payload.updatedAt,
              }));
              break;
            case 'presence:updated':
              setRoomState((prev) => ({
                ...prev,
                participants: event.payload.participants,
              }));
              break;
          }
        };

        ws.onclose = () => {
          if (disposed) return;
          wsRef.current = null;
          setSyncStatus(navigator.onLine ? 'reconnecting' : 'offline');
          const delay = Math.min(8000, 1000 * Math.pow(1.7, retryCountRef.current));
          retryCountRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setSyncStatus('offline');
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [isOnline, identity.roomCode]);

  const updateProfile = useCallback(
    (updates: Partial<{ name: string; role: ClientRole }>) => {
      setIdentity((prev) => {
        const next: StoredIdentity = {
          ...prev,
          name: updates.name !== undefined ? updates.name : prev.name,
          role: updates.role !== undefined ? updates.role : prev.role,
        };
        sendSocketEvent({
          type: 'role:update',
          payload: { name: next.name, role: next.role },
        });
        return next;
      });
    },
    [sendSocketEvent]
  );

  const switchRoom = useCallback((rawRoomCode: string) => {
    const code = normalizeRoomCode(rawRoomCode);
    const cached = loadCachedRoom(code);
    setRoomState(cached.state);
    setLastCachedAt(cached.cachedAt);
    pendingQueueRef.current = [];
    setIdentity((prev) => ({ ...prev, roomCode: code }));
  }, []);

  const pushLiveSong = useCallback(
    (songId: string, stanzaIndex = 0, activeSetlistId?: string) => {
      setRoomState((prev) => ({
        ...prev,
        liveSongId: songId,
        liveStanzaIndex: stanzaIndex,
        activeSetlistId: activeSetlistId || prev.activeSetlistId,
        updatedAt: new Date().toISOString(),
      }));
      sendSocketEvent({
        type: 'director:push_live',
        payload: { liveSongId: songId, liveStanzaIndex: stanzaIndex, activeSetlistId },
      });
    },
    [sendSocketEvent]
  );

  const pushStanza = useCallback(
    (stanzaIndex: number) => {
      setRoomState((prev) => ({
        ...prev,
        liveStanzaIndex: stanzaIndex,
        updatedAt: new Date().toISOString(),
      }));
      sendSocketEvent({
        type: 'director:push_stanza',
        payload: { liveStanzaIndex: stanzaIndex },
      });
    },
    [sendSocketEvent]
  );

  const pushCue = useCallback(
    (text: string | null) => {
      setRoomState((prev) => ({
        ...prev,
        liveCue: text
          ? { id: `local-${Date.now()}`, text, issuedAt: new Date().toISOString() }
          : null,
        updatedAt: new Date().toISOString(),
      }));
      sendSocketEvent({
        type: 'director:push_cue',
        payload: { text },
      });
    },
    [sendSocketEvent]
  );

  const setActiveSetlist = useCallback(
    (setlistId: string, pushFirstSong = false) => {
      setRoomState((prev) => {
        const sl = prev.setlists.find((item) => item.id === setlistId);
        const firstSongId =
          pushFirstSong && sl?.items[0]?.songId ? sl.items[0].songId : prev.liveSongId;
        return {
          ...prev,
          activeSetlistId: setlistId,
          liveSongId: firstSongId,
          liveStanzaIndex: pushFirstSong ? 0 : prev.liveStanzaIndex,
          updatedAt: new Date().toISOString(),
        };
      });
      sendSocketEvent({
        type: 'director:set_active_setlist',
        payload: { activeSetlistId: setlistId, pushFirstSong },
      });
    },
    [sendSocketEvent]
  );

  const saveSetlist = useCallback(
    (setlist: Setlist) => {
      setRoomState((prev) => {
        const exists = prev.setlists.some((s) => s.id === setlist.id);
        return {
          ...prev,
          setlists: exists
            ? prev.setlists.map((s) => (s.id === setlist.id ? setlist : s))
            : [...prev.setlists, setlist],
          updatedAt: new Date().toISOString(),
        };
      });
      sendSocketEvent({ type: 'setlist:save', payload: { setlist } });
    },
    [sendSocketEvent]
  );

  const deleteSetlist = useCallback(
    (setlistId: string) => {
      setRoomState((prev) => {
        if (prev.setlists.length <= 1) return prev;
        const remaining = prev.setlists.filter((s) => s.id !== setlistId);
        return {
          ...prev,
          setlists: remaining,
          activeSetlistId:
            prev.activeSetlistId === setlistId ? remaining[0].id : prev.activeSetlistId,
          updatedAt: new Date().toISOString(),
        };
      });
      sendSocketEvent({ type: 'setlist:delete', payload: { setlistId } });
    },
    [sendSocketEvent]
  );

  const saveSong = useCallback(
    (song: Song) => {
      setRoomState((prev) => {
        const exists = prev.songs.some((s) => s.id === song.id);
        return {
          ...prev,
          songs: exists
            ? prev.songs.map((s) => (s.id === song.id ? song : s))
            : [...prev.songs, song],
          updatedAt: new Date().toISOString(),
        };
      });
      sendSocketEvent({ type: 'song:save', payload: { song } });
    },
    [sendSocketEvent]
  );

  const deleteSong = useCallback(
    (songId: string) => {
      setRoomState((prev) => {
        if (prev.songs.length <= 1) return prev;
        const remaining = prev.songs.filter((s) => s.id !== songId);
        return {
          ...prev,
          songs: remaining,
          setlists: prev.setlists.map((sl) => ({
            ...sl,
            items: sl.items.filter((i) => i.songId !== songId),
          })),
          liveSongId: prev.liveSongId === songId ? remaining[0].id : prev.liveSongId,
          liveStanzaIndex: prev.liveSongId === songId ? 0 : prev.liveStanzaIndex,
          updatedAt: new Date().toISOString(),
        };
      });
      sendSocketEvent({ type: 'song:delete', payload: { songId } });
    },
    [sendSocketEvent]
  );

  const verifyDirectorPin = useCallback(
    async (pin: string): Promise<boolean> => {
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(identity.roomCode)}/pin`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'verify', pin }),
          }
        );
        if (!res.ok) return false;
        const data = (await res.json()) as { verified?: boolean };
        return Boolean(data.verified);
      } catch {
        return false;
      }
    },
    [identity.roomCode]
  );

  const configureDirectorPin = useCallback(
    async (action: 'set' | 'clear', pin?: string, currentPin?: string): Promise<string | null> => {
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(identity.roomCode)}/pin`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, pin, currentPin }),
          }
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          return data.error || 'Unable to update Director PIN.';
        }
        return null;
      } catch {
        return 'Offline — connect to the sanctuary network to update the Director PIN.';
      }
    },
    [identity.roomCode]
  );

  return {
    identity,
    roomState,
    syncStatus,
    isOnline,
    lastCachedAt,
    lastSyncEventId,
    updateProfile,
    switchRoom,
    pushLiveSong,
    pushStanza,
    pushCue,
    setActiveSetlist,
    saveSetlist,
    deleteSetlist,
    saveSong,
    deleteSong,
    refreshOfflineCache,
    verifyDirectorPin,
    configureDirectorPin,
  };
}

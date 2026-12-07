import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_MASS_SONGS, DEFAULT_SETLISTS } from '../data/massSongs';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  hashRoomPin,
  OperationType,
} from '../firebase';
import type {
  AuthUserSummary,
  ClientRole,
  ConnectedParticipant,
  PresenceClientEvent,
  PresenceServerEvent,
  RoomState,
  Setlist,
  Song,
} from '../types';
import { useOnlineStatus } from './usePWAInstall';

export type SyncStatus = 'connected' | 'reconnecting' | 'offline';

const STORAGE_PREFIX = 'chorally_room_cache_v2:';
const IDENTITY_KEY = 'chorally_identity_v2';

interface StoredIdentity {
  clientId: string;
  name: string;
  role: ClientRole;
  roomCode: string;
}

interface FirestoreRoomDoc {
  roomCode: string;
  ownerUid: string;
  activeSetlistId: string;
  liveSongId: string;
  liveStanzaIndex: number;
  liveCueText: string;
  liveCueId: string;
  hasDirectorPin: boolean;
  pinVersion: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface FirestoreSongDoc extends Song {
  roomCode: string;
  deleted: boolean;
  updatedAt?: Timestamp;
}

interface FirestoreSetlistDoc extends Omit<Setlist, 'updatedAt'> {
  roomCode: string;
  deleted: boolean;
  updatedAt?: Timestamp;
}

interface FirestoreDirectorDoc {
  uid: string;
  displayName: string;
  pinVersion: number;
  pinProof: string;
  grantedAt?: Timestamp;
}

function normalizeRoomCode(raw: string | null | undefined): string {
  const cleaned = (raw || 'SUNDAY-MASS')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return cleaned || 'SUNDAY-MASS';
}

function sanitizeId(raw: string, maxLen: number): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, maxLen);
  return cleaned || `id-${Date.now()}`;
}

function timestampToIso(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function timestampToMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function createFallbackRoomState(roomCode: string): RoomState {
  const firstSetlist = DEFAULT_SETLISTS[0];
  return {
    roomCode,
    roomExists: false,
    ownerUid: null,
    songs: DEFAULT_MASS_SONGS,
    setlists: DEFAULT_SETLISTS,
    activeSetlistId: firstSetlist.id,
    liveSongId: firstSetlist.items[0]?.songId || DEFAULT_MASS_SONGS[0].id,
    liveStanzaIndex: 0,
    liveCue: null,
    hasDirectorPin: false,
    pinVersion: 0,
    updatedAt: new Date().toISOString(),
    participants: [],
  };
}

function loadIdentity(): StoredIdentity {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');

  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
      return {
        clientId: parsed.clientId || crypto.randomUUID(),
        name: parsed.name || 'Choir Member',
        role: parsed.role === 'director' ? 'director' : 'member',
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
    role: 'member',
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

function mergeSongs(overrides: Map<string, FirestoreSongDoc>): Song[] {
  const result: Song[] = [];
  const seen = new Set<string>();

  for (const base of DEFAULT_MASS_SONGS) {
    seen.add(base.id);
    const ov = overrides.get(base.id);
    if (ov) {
      if (!ov.deleted) {
        result.push({
          id: ov.id,
          title: ov.title,
          category: ov.category,
          pdfPage: ov.pdfPage || undefined,
          keySignature: ov.keySignature || undefined,
          tempoNote: ov.tempoNote || undefined,
          stanzas: ov.stanzas,
        });
      }
    } else {
      result.push(base);
    }
  }

  for (const [id, ov] of overrides.entries()) {
    if (!seen.has(id) && !ov.deleted) {
      result.push({
        id: ov.id,
        title: ov.title,
        category: ov.category,
        pdfPage: ov.pdfPage || undefined,
        keySignature: ov.keySignature || undefined,
        tempoNote: ov.tempoNote || undefined,
        stanzas: ov.stanzas,
      });
    }
  }

  return result.length > 0 ? result : DEFAULT_MASS_SONGS;
}

function mergeSetlists(overrides: Map<string, FirestoreSetlistDoc>): Setlist[] {
  const result: Setlist[] = [];
  const seen = new Set<string>();

  for (const base of DEFAULT_SETLISTS) {
    seen.add(base.id);
    const ov = overrides.get(base.id);
    if (ov) {
      if (!ov.deleted) {
        result.push({
          id: ov.id,
          name: ov.name,
          occasion: ov.occasion,
          updatedAt: timestampToIso(ov.updatedAt),
          items: ov.items,
        });
      }
    } else {
      result.push(base);
    }
  }

  for (const [id, ov] of overrides.entries()) {
    if (!seen.has(id) && !ov.deleted) {
      result.push({
        id: ov.id,
        name: ov.name,
        occasion: ov.occasion,
        updatedAt: timestampToIso(ov.updatedAt),
        items: ov.items,
      });
    }
  }

  return result.length > 0 ? result : DEFAULT_SETLISTS;
}

export function useChoirSync() {
  const isOnline = useOnlineStatus();
  const [identity, setIdentity] = useState<StoredIdentity>(() => loadIdentity());
  const initialCache = useRef(loadCachedRoom(identity.roomCode));

  const [roomState, setRoomState] = useState<RoomState>(initialCache.current.state);
  const [lastCachedAt, setLastCachedAt] = useState<string>(initialCache.current.cachedAt);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isOnline ? 'reconnecting' : 'offline');
  const [lastSyncEventId, setLastSyncEventId] = useState<number>(0);

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [directorGrant, setDirectorGrant] = useState<FirestoreDirectorDoc | null>(null);
  const [directorGrantLoaded, setDirectorGrantLoaded] = useState(false);

  const [listenerEpoch, setListenerEpoch] = useState(0);

  const songOverridesRef = useRef<Map<string, FirestoreSongDoc>>(new Map());
  const setlistOverridesRef = useRef<Map<string, FirestoreSetlistDoc>>(new Map());
  const roomStateRef = useRef<RoomState>(roomState);
  roomStateRef.current = roomState;

  const identityRef = useRef<StoredIdentity>(identity);
  identityRef.current = identity;

  const presenceWsRef = useRef<WebSocket | null>(null);
  const reconnectWsRef = useRef<(() => void) | null>(null);
  const pongTimeoutRef = useRef<number | null>(null);
  const nudgeFallbackTimerRef = useRef<number | null>(null);
  const lastServerUpdatedAtMsRef = useRef<number>(0);
  const lastServerSnapAtRef = useRef<number>(0);
  const lastForcedServerReadAtRef = useRef<number>(0);
  const hiddenAtRef = useRef<number | null>(null);
  const isResettingNetworkRef = useRef<boolean>(false);
  const prevRoomCodeRef = useRef<string>(identity.roomCode);

  const clearNudgeFallbackTimer = useCallback(() => {
    if (nudgeFallbackTimerRef.current !== null) {
      window.clearTimeout(nudgeFallbackTimerRef.current);
      nudgeFallbackTimerRef.current = null;
    }
  }, []);

  const applyRoomDoc = useCallback(
    (roomCode: string, data: FirestoreRoomDoc, fromCache: boolean) => {
      if (identityRef.current.roomCode !== roomCode) return;

      const updatedAtMs = timestampToMillis(data.updatedAt);

      if (!fromCache) {
        clearNudgeFallbackTimer();
        lastServerSnapAtRef.current = Date.now();
        if (updatedAtMs > 0 && updatedAtMs < lastServerUpdatedAtMsRef.current) {
          return;
        }
        if (updatedAtMs > lastServerUpdatedAtMsRef.current) {
          lastServerUpdatedAtMsRef.current = updatedAtMs;
        }
      } else if (
        lastServerUpdatedAtMsRef.current > 0 &&
        (updatedAtMs === 0 || updatedAtMs <= lastServerUpdatedAtMsRef.current)
      ) {
        // Never allow stale IndexedDB cache to roll back fresher verified server state
        return;
      }

      setRoomState((prev) => ({
        ...prev,
        roomCode,
        roomExists: true,
        ownerUid: data.ownerUid || null,
        activeSetlistId: data.activeSetlistId || prev.activeSetlistId,
        liveSongId: data.liveSongId || prev.liveSongId,
        liveStanzaIndex: typeof data.liveStanzaIndex === 'number' ? data.liveStanzaIndex : 0,
        liveCue: data.liveCueText
          ? {
              id: data.liveCueId || 'cue',
              text: data.liveCueText,
              issuedAt: timestampToIso(data.updatedAt),
            }
          : null,
        hasDirectorPin: Boolean(data.hasDirectorPin),
        pinVersion: typeof data.pinVersion === 'number' ? data.pinVersion : 0,
        updatedAt: timestampToIso(data.updatedAt),
      }));
      setLastSyncEventId((n) => n + 1);
    },
    [clearNudgeFallbackTimer]
  );

  const syncRoomFromServer = useCallback(
    async (forceImmediate = false): Promise<boolean> => {
      if (!navigator.onLine) return false;
      const now = Date.now();
      if (!forceImmediate && now - lastForcedServerReadAtRef.current < 1000) {
        return false;
      }
      lastForcedServerReadAtRef.current = now;

      const roomCode = identityRef.current.roomCode;
      try {
        const snap = await getDocFromServer(doc(db, 'rooms', roomCode));
        if (identityRef.current.roomCode !== roomCode) return false;
        setSyncStatus('connected');
        if (snap.exists()) {
          applyRoomDoc(roomCode, snap.data() as FirestoreRoomDoc, false);
        }
        return true;
      } catch {
        return false;
      }
    },
    [applyRoomDoc]
  );

  // Listen to Firebase Authentication state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        setAuthUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          emailVerified: fbUser.emailVerified,
        });
        if (fbUser.displayName) {
          setIdentity((prev) =>
            prev.name === 'Choir Member' ? { ...prev, name: fbUser.displayName || prev.name } : prev
          );
        }
      } else {
        setAuthUser(null);
        setDirectorGrant(null);
        setDirectorGrantLoaded(true);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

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

  // Compute persistent Director authorization status
  const isAuthorizedDirector = useMemo(() => {
    if (!authUser || !authUser.emailVerified) return false;
    if (!roomState.roomExists || !roomState.hasDirectorPin) return true;
    return Boolean(directorGrant && directorGrant.pinVersion === roomState.pinVersion);
  }, [authUser, roomState.roomExists, roomState.hasDirectorPin, roomState.pinVersion, directorGrant]);

  const isRoomOwnerOrAdmin = useMemo(() => {
    if (!authUser || !authUser.emailVerified) return false;
    if (authUser.email === 'fritzrace@gmail.com') return true;
    return Boolean(roomState.ownerUid && roomState.ownerUid === authUser.uid);
  }, [authUser, roomState.ownerUid]);

  // Automatically drop back to member view if PIN was rotated/enabled by another device or user signed out
  useEffect(() => {
    if (!authReady) return;
    if (identity.role === 'director') {
      if (!authUser) {
        setIdentity((prev) => ({ ...prev, role: 'member' }));
      } else if (roomState.hasDirectorPin && directorGrantLoaded && !isAuthorizedDirector) {
        setIdentity((prev) => ({ ...prev, role: 'member' }));
      }
    }
  }, [
    authReady,
    authUser,
    identity.role,
    roomState.hasDirectorPin,
    directorGrantLoaded,
    isAuthorizedDirector,
  ]);

  // Subscribe to Firestore Room, Songs, and Setlists (works for both congregation and directors!)
  useEffect(() => {
    const roomCode = identity.roomCode;
    const isRoomSwitch = prevRoomCodeRef.current !== roomCode;
    prevRoomCodeRef.current = roomCode;

    if (isRoomSwitch) {
      lastServerUpdatedAtMsRef.current = 0;
      lastServerSnapAtRef.current = 0;
      songOverridesRef.current = new Map();
      setlistOverridesRef.current = new Map();
    }

    const roomPath = `rooms/${roomCode}`;
    const roomRef = doc(db, 'rooms', roomCode);
    let receivedServerSnapForEffect = false;
    let initialServerFallbackTimer: number | null = null;

    if (isOnline) {
      initialServerFallbackTimer = window.setTimeout(() => {
        if (!receivedServerSnapForEffect && navigator.onLine) {
          void syncRoomFromServer(false);
        }
      }, 900);
    }

    const unsubRoom = onSnapshot(
      roomRef,
      { includeMetadataChanges: true },
      (snap) => {
        if (!snap.metadata.fromCache) {
          receivedServerSnapForEffect = true;
          if (initialServerFallbackTimer !== null) {
            window.clearTimeout(initialServerFallbackTimer);
            initialServerFallbackTimer = null;
          }
        }

        if (!isOnline) {
          setSyncStatus('offline');
        } else {
          setSyncStatus(snap.metadata.fromCache ? 'reconnecting' : 'connected');
        }

        if (snap.exists()) {
          applyRoomDoc(roomCode, snap.data() as FirestoreRoomDoc, snap.metadata.fromCache);
        } else if (!snap.metadata.fromCache) {
          setRoomState((prev) => ({
            ...prev,
            roomCode,
            roomExists: false,
            ownerUid: null,
            hasDirectorPin: false,
            pinVersion: 0,
          }));
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, roomPath);
      }
    );

    const songsPath = `rooms/${roomCode}/songs`;
    const songsQuery = query(
      collection(db, 'rooms', roomCode, 'songs'),
      where('roomCode', '==', roomCode),
      limit(100)
    );
    const unsubSongs = onSnapshot(
      songsQuery,
      (snap) => {
        const nextMap = new Map<string, FirestoreSongDoc>();
        snap.forEach((docSnap) => {
          nextMap.set(docSnap.id, docSnap.data() as FirestoreSongDoc);
        });
        songOverridesRef.current = nextMap;
        setRoomState((prev) => ({
          ...prev,
          songs: mergeSongs(nextMap),
        }));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, songsPath);
      }
    );

    const setlistsPath = `rooms/${roomCode}/setlists`;
    const setlistsQuery = query(
      collection(db, 'rooms', roomCode, 'setlists'),
      where('roomCode', '==', roomCode),
      limit(50)
    );
    const unsubSetlists = onSnapshot(
      setlistsQuery,
      (snap) => {
        const nextMap = new Map<string, FirestoreSetlistDoc>();
        snap.forEach((docSnap) => {
          nextMap.set(docSnap.id, docSnap.data() as FirestoreSetlistDoc);
        });
        setlistOverridesRef.current = nextMap;
        setRoomState((prev) => {
          const merged = mergeSetlists(nextMap);
          const activeExists = merged.some((sl) => sl.id === prev.activeSetlistId);
          return {
            ...prev,
            setlists: merged,
            activeSetlistId: activeExists ? prev.activeSetlistId : merged[0].id,
          };
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, setlistsPath);
      }
    );

    return () => {
      if (initialServerFallbackTimer !== null) {
        window.clearTimeout(initialServerFallbackTimer);
      }
      unsubRoom();
      unsubSongs();
      unsubSetlists();
    };
  }, [identity.roomCode, isOnline, listenerEpoch, applyRoomDoc, syncRoomFromServer]);

  // Subscribe to this signed-in user's persistent Director Grant doc for the current room
  useEffect(() => {
    if (!authReady || !authUser) {
      setDirectorGrant(null);
      setDirectorGrantLoaded(true);
      return;
    }

    setDirectorGrantLoaded(false);
    const grantPath = `rooms/${identity.roomCode}/directors/${authUser.uid}`;
    const grantRef = doc(db, 'rooms', identity.roomCode, 'directors', authUser.uid);

    const unsub = onSnapshot(
      grantRef,
      (snap) => {
        setDirectorGrant(snap.exists() ? (snap.data() as FirestoreDirectorDoc) : null);
        setDirectorGrantLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, grantPath);
      }
    );

    return unsub;
  }, [authReady, authUser, identity.roomCode]);

  // Lightweight WebSocket Presence & Zero-Trust Live Stage Nudge
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
      reconnectWsRef.current = null;
      if (presenceWsRef.current) {
        presenceWsRef.current.close();
        presenceWsRef.current = null;
      }
      return;
    }

    let disposed = false;
    let retryTimer: number | null = null;
    let retries = 0;

    const connect = () => {
      if (disposed) return;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      try {
        const ws = new WebSocket(wsUrl);
        presenceWsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          retries = 0;
          const curr = identityRef.current;
          const joinMsg: PresenceClientEvent = {
            type: 'presence:join',
            payload: {
              roomCode: curr.roomCode,
              clientId: curr.clientId,
              name: curr.name,
              role: curr.role,
            },
          };
          ws.send(JSON.stringify(joinMsg));
        };

        ws.onmessage = (msg) => {
          try {
            const event = JSON.parse(String(msg.data)) as PresenceServerEvent;
            if (event.type === 'presence:pong') {
              if (pongTimeoutRef.current !== null) {
                window.clearTimeout(pongTimeoutRef.current);
                pongTimeoutRef.current = null;
              }
              return;
            }
            if (event.type === 'presence:updated') {
              setRoomState((prev) => ({
                ...prev,
                participants: event.payload.participants as ConnectedParticipant[],
              }));
              return;
            }
            if (event.type === 'stage:nudge') {
              if (
                event.payload.roomCode !== identityRef.current.roomCode ||
                identityRef.current.role === 'director'
              ) {
                return;
              }
              // If Firestore onSnapshot just delivered a fresh server update, skip extra read
              if (Date.now() - lastServerSnapAtRef.current < 250) {
                return;
              }
              clearNudgeFallbackTimer();
              nudgeFallbackTimerRef.current = window.setTimeout(() => {
                nudgeFallbackTimerRef.current = null;
                void syncRoomFromServer(false);
              }, 350);
            }
          } catch {
            // ignore malformed presence
          }
        };

        ws.onclose = () => {
          if (disposed) return;
          if (presenceWsRef.current === ws) {
            presenceWsRef.current = null;
          }
          const delay = Math.min(10000, 1200 * Math.pow(1.6, retries));
          retries += 1;
          retryTimer = window.setTimeout(connect, delay);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        // presence optional
      }
    };

    reconnectWsRef.current = () => {
      if (disposed) return;
      retries = 0;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (presenceWsRef.current) {
        try {
          presenceWsRef.current.close();
        } catch {
          // ignore
        }
        presenceWsRef.current = null;
      }
      connect();
    };

    connect();

    return () => {
      disposed = true;
      reconnectWsRef.current = null;
      clearNudgeFallbackTimer();
      if (pongTimeoutRef.current !== null) {
        window.clearTimeout(pongTimeoutRef.current);
        pongTimeoutRef.current = null;
      }
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (presenceWsRef.current) {
        presenceWsRef.current.close();
        presenceWsRef.current = null;
      }
    };
  }, [isOnline, identity.roomCode, clearNudgeFallbackTimer, syncRoomFromServer]);

  // Mobile screen-wake & foreground resume recovery (handles phone screen lock/unlock)
  useEffect(() => {
    const recoverOnResume = async (forceTransportReset: boolean) => {
      if (!navigator.onLine) return;

      // Verify WebSocket is genuinely alive after sleep; force-reconnect if dead or half-open
      const ws = presenceWsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        reconnectWsRef.current?.();
      } else {
        try {
          const pingMsg: PresenceClientEvent = {
            type: 'presence:ping',
            payload: { ts: Date.now() },
          };
          ws.send(JSON.stringify(pingMsg));
          if (pongTimeoutRef.current !== null) {
            window.clearTimeout(pongTimeoutRef.current);
          }
          pongTimeoutRef.current = window.setTimeout(() => {
            pongTimeoutRef.current = null;
            reconnectWsRef.current?.();
          }, 2000);
        } catch {
          reconnectWsRef.current?.();
        }
      }

      // For choir/congregation devices waking from screen lock, drop any zombie TCP socket
      // and open a fresh Firestore long-polling listener before pulling latest live stanza
      if (
        forceTransportReset &&
        identityRef.current.role === 'member' &&
        !isResettingNetworkRef.current
      ) {
        isResettingNetworkRef.current = true;
        setSyncStatus('reconnecting');
        try {
          await disableNetwork(db);
          await enableNetwork(db);
          setListenerEpoch((n) => n + 1);
          await syncRoomFromServer(true);
        } catch {
          await syncRoomFromServer(true);
        } finally {
          isResettingNetworkRef.current = false;
        }
        return;
      }

      await syncRoomFromServer(true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        const awayMs = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
        hiddenAtRef.current = null;
        void recoverOnResume(awayMs >= 2500);
      }
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        hiddenAtRef.current = null;
        void recoverOnResume(true);
      }
    };

    const handleOnline = () => {
      void recoverOnResume(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [syncRoomFromServer]);

  const sendPresenceUpdate = useCallback((name: string, role: ClientRole) => {
    const ws = presenceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const msg: PresenceClientEvent = {
        type: 'presence:update',
        payload: { name, role },
      };
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const sendStageNudge = useCallback(() => {
    const ws = presenceWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const msg: PresenceClientEvent = {
        type: 'stage:nudge',
        payload: {
          roomCode: roomStateRef.current.roomCode,
          seq: Date.now(),
        },
      };
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Ensure the room document exists in Firestore before a director updates it
  const ensureRoomExists = useCallback(
    async (overrides?: Partial<{ activeSetlistId: string; liveSongId: string; liveStanzaIndex: number; liveCueText: string; liveCueId: string }>): Promise<boolean> => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) return false;

      const state = roomStateRef.current;
      const roomCode = state.roomCode;
      const roomRef = doc(db, 'rooms', roomCode);

      if (state.roomExists) return true;

      try {
        const existingSnap = await getDoc(roomRef);
        if (existingSnap.exists()) return true;

        const batch = writeBatch(db);
        batch.set(roomRef, {
          roomCode,
          ownerUid: currentUser.uid,
          activeSetlistId: sanitizeId(overrides?.activeSetlistId || state.activeSetlistId, 80),
          liveSongId: sanitizeId(overrides?.liveSongId || state.liveSongId, 80),
          liveStanzaIndex: Math.max(0, Math.min(200, overrides?.liveStanzaIndex ?? state.liveStanzaIndex)),
          liveCueText: (overrides?.liveCueText ?? state.liveCue?.text ?? '').slice(0, 140),
          liveCueId: (overrides?.liveCueId ?? state.liveCue?.id ?? '').slice(0, 80),
          hasDirectorPin: false,
          pinVersion: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'rooms', roomCode, 'directors', currentUser.uid), {
          uid: currentUser.uid,
          displayName: (identityRef.current.name || currentUser.displayName || 'Choir Director').slice(0, 60),
          pinVersion: 0,
          pinProof: '',
          grantedAt: serverTimestamp(),
        });
        await batch.commit();
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
      }
    },
    []
  );

  const signInDirector = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified) {
        return { ok: false, error: 'Please sign in with a verified Google account.' };
      }
      return { ok: true };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in cancelled.';
      if (msg.includes('popup-closed-by-user')) {
        return { ok: false, error: 'Sign-in was cancelled.' };
      }
      return { ok: false, error: 'Unable to sign in right now. Please try again.' };
    }
  }, []);

  const signOutDirector = useCallback(async () => {
    try {
      await signOut(auth);
    } finally {
      setIdentity((prev) => {
        sendPresenceUpdate(prev.name, 'member');
        return { ...prev, role: 'member' };
      });
    }
  }, [sendPresenceUpdate]);

  const lockThisDevice = useCallback(async () => {
    const currentUser = auth.currentUser;
    const roomCode = roomStateRef.current.roomCode;
    if (currentUser && roomStateRef.current.hasDirectorPin) {
      const grantPath = `rooms/${roomCode}/directors/${currentUser.uid}`;
      try {
        await deleteDoc(doc(db, 'rooms', roomCode, 'directors', currentUser.uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, grantPath);
      }
    }
    setIdentity((prev) => {
      sendPresenceUpdate(prev.name, 'member');
      return { ...prev, role: 'member' };
    });
  }, [sendPresenceUpdate]);

  const updateProfile = useCallback(
    (updates: Partial<{ name: string; role: ClientRole }>) => {
      setIdentity((prev) => {
        const next: StoredIdentity = {
          ...prev,
          name: updates.name !== undefined ? updates.name : prev.name,
          role: updates.role !== undefined ? updates.role : prev.role,
        };
        sendPresenceUpdate(next.name, next.role);
        return next;
      });
    },
    [sendPresenceUpdate]
  );

  const switchRoom = useCallback((rawRoomCode: string) => {
    const code = normalizeRoomCode(rawRoomCode);
    const cached = loadCachedRoom(code);
    setRoomState(cached.state);
    setLastCachedAt(cached.cachedAt);
    setDirectorGrant(null);
    setIdentity((prev) => ({ ...prev, roomCode: code, role: 'member' }));
  }, []);

  const unlockDirectorWithPin = useCallback(
    async (pin: string): Promise<{ ok: boolean; error?: string }> => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) {
        return { ok: false, error: 'Please sign in with Google first.' };
      }

      const state = roomStateRef.current;
      const roomCode = state.roomCode;
      const cleanPin = pin.trim();
      if (!cleanPin) {
        return { ok: false, error: 'Please enter the Director PIN.' };
      }

      const pinProof = await hashRoomPin(roomCode, cleanPin);
      const grantRef = doc(db, 'rooms', roomCode, 'directors', currentUser.uid);

      try {
        await setDoc(grantRef, {
          uid: currentUser.uid,
          displayName: (identityRef.current.name || currentUser.displayName || 'Choir Director').slice(0, 60),
          pinVersion: state.pinVersion,
          pinProof,
          grantedAt: serverTimestamp(),
        });
        setIdentity((prev) => {
          sendPresenceUpdate(prev.name, 'director');
          return { ...prev, role: 'director' };
        });
        return { ok: true };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
          return { ok: false, error: 'Incorrect Director PIN. Please try again.' };
        }
        return { ok: false, error: 'Unable to verify PIN while offline. Reconnect and try again.' };
      }
    },
    [sendPresenceUpdate]
  );

  const configureDirectorPin = useCallback(
    async (
      action: 'set' | 'clear',
      pin?: string,
      currentPin?: string
    ): Promise<string | null> => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.emailVerified) {
        return 'Sign in with Google to configure the Director PIN.';
      }
      if (!navigator.onLine) {
        return 'Offline — connect to the sanctuary network to update the Director PIN.';
      }

      const state = roomStateRef.current;
      const roomCode = state.roomCode;
      const roomRef = doc(db, 'rooms', roomCode);
      const secretRef = doc(db, 'rooms', roomCode, 'secrets', 'pin');
      const directorRef = doc(db, 'rooms', roomCode, 'directors', currentUser.uid);

      if (action === 'set') {
        const cleanPin = (pin || '').trim();
        if (cleanPin.length < 4 || cleanPin.length > 12) {
          return 'PIN must be between 4 and 12 characters.';
        }

        const pinHash = await hashRoomPin(roomCode, cleanPin);
        const prevProof = currentPin?.trim()
          ? await hashRoomPin(roomCode, currentPin.trim())
          : undefined;

        const batch = writeBatch(db);
        const existingSnap = await getDoc(roomRef);

        if (!existingSnap.exists()) {
          batch.set(roomRef, {
            roomCode,
            ownerUid: currentUser.uid,
            activeSetlistId: sanitizeId(state.activeSetlistId, 80),
            liveSongId: sanitizeId(state.liveSongId, 80),
            liveStanzaIndex: Math.max(0, Math.min(200, state.liveStanzaIndex)),
            liveCueText: (state.liveCue?.text ?? '').slice(0, 140),
            liveCueId: (state.liveCue?.id ?? '').slice(0, 80),
            hasDirectorPin: true,
            pinVersion: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(secretRef, {
            pinHash,
            pinVersion: 1,
            updatedBy: currentUser.uid,
            updatedAt: serverTimestamp(),
          });
          batch.set(directorRef, {
            uid: currentUser.uid,
            displayName: (identityRef.current.name || currentUser.displayName || 'Choir Director').slice(0, 60),
            pinVersion: 1,
            pinProof: pinHash,
            grantedAt: serverTimestamp(),
          });
        } else {
          const currentData = existingSnap.data() as FirestoreRoomDoc;
          const nextVersion = (currentData.pinVersion || 0) + 1;

          batch.update(roomRef, {
            hasDirectorPin: true,
            pinVersion: nextVersion,
            updatedAt: serverTimestamp(),
          });

          const secretPayload: Record<string, unknown> = {
            pinHash,
            pinVersion: nextVersion,
            updatedBy: currentUser.uid,
            updatedAt: serverTimestamp(),
          };
          if (prevProof) {
            secretPayload.previousPinProof = prevProof;
          }
          batch.set(secretRef, secretPayload);

          batch.set(directorRef, {
            uid: currentUser.uid,
            displayName: (identityRef.current.name || currentUser.displayName || 'Choir Director').slice(0, 60),
            pinVersion: nextVersion,
            pinProof: pinHash,
            grantedAt: serverTimestamp(),
          });
        }

        try {
          await batch.commit();
          return null;
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          if (msg.toLowerCase().includes('permission')) {
            return 'Current PIN is incorrect or you do not have permission to change it.';
          }
          return 'Unable to save Director PIN right now.';
        }
      }

      // Clear PIN
      try {
        const existingSnap = await getDoc(roomRef);
        if (!existingSnap.exists()) return null;
        const currentData = existingSnap.data() as FirestoreRoomDoc;
        const nextVersion = (currentData.pinVersion || 0) + 1;

        const batch = writeBatch(db);
        batch.update(roomRef, {
          hasDirectorPin: false,
          pinVersion: nextVersion,
          updatedAt: serverTimestamp(),
        });
        batch.delete(secretRef);
        await batch.commit();
        return null;
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.toLowerCase().includes('permission')) {
          return 'Only the room owner or an authorized director can remove the PIN.';
        }
        return 'Unable to remove Director PIN right now.';
      }
    },
    []
  );

  const pushLiveSong = useCallback(
    (songId: string, stanzaIndex = 0, activeSetlistId?: string) => {
      const cleanSongId = sanitizeId(songId, 80);
      const cleanSetlistId = sanitizeId(activeSetlistId || roomStateRef.current.activeSetlistId, 80);
      const cleanStanza = Math.max(0, Math.min(200, Math.floor(stanzaIndex)));

      setRoomState((prev) => ({
        ...prev,
        liveSongId: cleanSongId,
        liveStanzaIndex: cleanStanza,
        activeSetlistId: cleanSetlistId,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists({
          liveSongId: cleanSongId,
          liveStanzaIndex: cleanStanza,
          activeSetlistId: cleanSetlistId,
        });
        if (!ready) return;
        const roomPath = `rooms/${roomCode}`;
        try {
          await updateDoc(doc(db, 'rooms', roomCode), {
            liveSongId: cleanSongId,
            liveStanzaIndex: cleanStanza,
            activeSetlistId: cleanSetlistId,
            updatedAt: serverTimestamp(),
          });
          sendStageNudge();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, roomPath);
        }
      })();
    },
    [ensureRoomExists, sendStageNudge]
  );

  const pushStanza = useCallback(
    (stanzaIndex: number) => {
      const cleanStanza = Math.max(0, Math.min(200, Math.floor(stanzaIndex)));
      setRoomState((prev) => ({
        ...prev,
        liveStanzaIndex: cleanStanza,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists({ liveStanzaIndex: cleanStanza });
        if (!ready) return;
        const roomPath = `rooms/${roomCode}`;
        try {
          await updateDoc(doc(db, 'rooms', roomCode), {
            liveStanzaIndex: cleanStanza,
            updatedAt: serverTimestamp(),
          });
          sendStageNudge();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, roomPath);
        }
      })();
    },
    [ensureRoomExists, sendStageNudge]
  );

  const pushCue = useCallback(
    (text: string | null) => {
      const cleanText = text ? text.trim().slice(0, 140) : '';
      const cueId = cleanText ? `cue-${Date.now()}` : '';

      setRoomState((prev) => ({
        ...prev,
        liveCue: cleanText
          ? { id: cueId, text: cleanText, issuedAt: new Date().toISOString() }
          : null,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists({ liveCueText: cleanText, liveCueId: cueId });
        if (!ready) return;
        const roomPath = `rooms/${roomCode}`;
        try {
          await updateDoc(doc(db, 'rooms', roomCode), {
            liveCueText: cleanText,
            liveCueId: cueId,
            updatedAt: serverTimestamp(),
          });
          sendStageNudge();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, roomPath);
        }
      })();
    },
    [ensureRoomExists, sendStageNudge]
  );

  const setActiveSetlist = useCallback(
    (setlistId: string, pushFirstSong = false) => {
      const cleanSetlistId = sanitizeId(setlistId, 80);
      const sl = roomStateRef.current.setlists.find((item) => item.id === cleanSetlistId);
      const firstSongId =
        pushFirstSong && sl?.items[0]?.songId
          ? sanitizeId(sl.items[0].songId, 80)
          : sanitizeId(roomStateRef.current.liveSongId, 80);
      const nextStanza = pushFirstSong ? 0 : roomStateRef.current.liveStanzaIndex;

      setRoomState((prev) => ({
        ...prev,
        activeSetlistId: cleanSetlistId,
        liveSongId: firstSongId,
        liveStanzaIndex: nextStanza,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists({
          activeSetlistId: cleanSetlistId,
          liveSongId: firstSongId,
          liveStanzaIndex: nextStanza,
        });
        if (!ready) return;
        const roomPath = `rooms/${roomCode}`;
        try {
          await updateDoc(doc(db, 'rooms', roomCode), {
            activeSetlistId: cleanSetlistId,
            liveSongId: firstSongId,
            liveStanzaIndex: nextStanza,
            updatedAt: serverTimestamp(),
          });
          sendStageNudge();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, roomPath);
        }
      })();
    },
    [ensureRoomExists, sendStageNudge]
  );

  const saveSetlist = useCallback(
    (setlist: Setlist) => {
      const cleanId = sanitizeId(setlist.id, 80);
      const cleanSetlist: Setlist = {
        id: cleanId,
        name: setlist.name.trim().slice(0, 100) || 'Mass Setlist',
        occasion: (setlist.occasion || '').trim().slice(0, 100),
        updatedAt: new Date().toISOString(),
        items: setlist.items.slice(0, 40).map((item, idx) => ({
          id: sanitizeId(item.id || `${cleanId}-i-${idx}`, 64),
          songId: sanitizeId(item.songId, 80),
          partLabel: (item.partLabel || 'Hymn').trim().slice(0, 40),
          ...(item.notes ? { notes: item.notes.trim().slice(0, 140) } : {}),
        })),
      };

      setRoomState((prev) => {
        const exists = prev.setlists.some((s) => s.id === cleanSetlist.id);
        return {
          ...prev,
          setlists: exists
            ? prev.setlists.map((s) => (s.id === cleanSetlist.id ? cleanSetlist : s))
            : [...prev.setlists, cleanSetlist],
          updatedAt: new Date().toISOString(),
        };
      });

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists();
        if (!ready) return;
        const path = `rooms/${roomCode}/setlists/${cleanId}`;
        try {
          await setDoc(doc(db, 'rooms', roomCode, 'setlists', cleanId), {
            id: cleanId,
            roomCode,
            name: cleanSetlist.name,
            occasion: cleanSetlist.occasion,
            items: cleanSetlist.items,
            deleted: false,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, path);
        }
      })();
    },
    [ensureRoomExists]
  );

  const deleteSetlist = useCallback(
    (setlistId: string) => {
      const cleanId = sanitizeId(setlistId, 80);
      const current = roomStateRef.current;
      if (current.setlists.length <= 1) return;
      const target = current.setlists.find((s) => s.id === cleanId);
      const remaining = current.setlists.filter((s) => s.id !== cleanId);
      const nextActive =
        current.activeSetlistId === cleanId ? remaining[0].id : current.activeSetlistId;

      setRoomState((prev) => ({
        ...prev,
        setlists: remaining,
        activeSetlistId: nextActive,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists();
        if (!ready) return;
        const isDefault = DEFAULT_SETLISTS.some((s) => s.id === cleanId);
        const path = `rooms/${roomCode}/setlists/${cleanId}`;
        try {
          if (isDefault) {
            await setDoc(doc(db, 'rooms', roomCode, 'setlists', cleanId), {
              id: cleanId,
              roomCode,
              name: target?.name || 'Removed Setlist',
              occasion: target?.occasion || '',
              items: [],
              deleted: true,
              updatedAt: serverTimestamp(),
            });
          } else {
            await deleteDoc(doc(db, 'rooms', roomCode, 'setlists', cleanId));
          }
          if (current.activeSetlistId === cleanId) {
            await updateDoc(doc(db, 'rooms', roomCode), {
              activeSetlistId: nextActive,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      })();
    },
    [ensureRoomExists]
  );

  const saveSong = useCallback(
    (song: Song) => {
      const cleanId = sanitizeId(song.id, 80);
      const cleanSong: Song = {
        id: cleanId,
        title: song.title.trim().slice(0, 120) || 'Untitled Hymn',
        category: song.category,
        pdfPage: song.pdfPage,
        keySignature: song.keySignature?.trim().slice(0, 32) || undefined,
        tempoNote: song.tempoNote?.trim().slice(0, 80) || undefined,
        stanzas: song.stanzas.slice(0, 30).map((st, idx) => ({
          id: sanitizeId(st.id || `${cleanId}-st-${idx + 1}`, 64),
          ...(st.label ? { label: st.label.trim().slice(0, 40) } : {}),
          isRefrain: Boolean(st.isRefrain),
          isDescant: Boolean(st.isDescant),
          lines: st.lines.map((l) => l.trim()).filter(Boolean).slice(0, 20),
        })),
      };

      setRoomState((prev) => {
        const exists = prev.songs.some((s) => s.id === cleanSong.id);
        return {
          ...prev,
          songs: exists
            ? prev.songs.map((s) => (s.id === cleanSong.id ? cleanSong : s))
            : [...prev.songs, cleanSong],
          updatedAt: new Date().toISOString(),
        };
      });

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists();
        if (!ready) return;
        const path = `rooms/${roomCode}/songs/${cleanId}`;
        try {
          await setDoc(doc(db, 'rooms', roomCode, 'songs', cleanId), {
            id: cleanId,
            roomCode,
            title: cleanSong.title,
            category: cleanSong.category,
            pdfPage: typeof cleanSong.pdfPage === 'number' ? Math.max(0, Math.min(500, cleanSong.pdfPage)) : 0,
            keySignature: cleanSong.keySignature || '',
            tempoNote: cleanSong.tempoNote || '',
            stanzas: cleanSong.stanzas,
            deleted: false,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, path);
        }
      })();
    },
    [ensureRoomExists]
  );

  const deleteSong = useCallback(
    (songId: string) => {
      const cleanId = sanitizeId(songId, 80);
      const current = roomStateRef.current;
      if (current.songs.length <= 1) return;
      const target = current.songs.find((s) => s.id === cleanId);
      const remaining = current.songs.filter((s) => s.id !== cleanId);
      const nextLiveId = current.liveSongId === cleanId ? remaining[0].id : current.liveSongId;

      setRoomState((prev) => ({
        ...prev,
        songs: remaining,
        liveSongId: nextLiveId,
        liveStanzaIndex: prev.liveSongId === cleanId ? 0 : prev.liveStanzaIndex,
        updatedAt: new Date().toISOString(),
      }));

      void (async () => {
        const roomCode = roomStateRef.current.roomCode;
        const ready = await ensureRoomExists();
        if (!ready) return;
        const isDefault = DEFAULT_MASS_SONGS.some((s) => s.id === cleanId);
        const path = `rooms/${roomCode}/songs/${cleanId}`;
        try {
          if (isDefault) {
            await setDoc(doc(db, 'rooms', roomCode, 'songs', cleanId), {
              id: cleanId,
              roomCode,
              title: target?.title || 'Removed Hymn',
              category: target?.category || 'Communion',
              pdfPage: 0,
              keySignature: '',
              tempoNote: '',
              stanzas: [{ id: 'removed', lines: ['Removed'] }],
              deleted: true,
              updatedAt: serverTimestamp(),
            });
          } else {
            await deleteDoc(doc(db, 'rooms', roomCode, 'songs', cleanId));
          }
          if (current.liveSongId === cleanId) {
            await updateDoc(doc(db, 'rooms', roomCode), {
              liveSongId: nextLiveId,
              liveStanzaIndex: 0,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, path);
        }
      })();
    },
    [ensureRoomExists]
  );

  const refreshOfflineCache = useCallback(async (): Promise<boolean> => {
    if (!navigator.onLine) return false;
    const roomCode = roomStateRef.current.roomCode;
    try {
      const roomSnap = await getDocFromServer(doc(db, 'rooms', roomCode));
      if (roomSnap.exists()) {
        applyRoomDoc(roomCode, roomSnap.data() as FirestoreRoomDoc, false);
      }
      await getDocs(
        query(
          collection(db, 'rooms', roomCode, 'songs'),
          where('roomCode', '==', roomCode),
          limit(100)
        )
      );
      await getDocs(
        query(
          collection(db, 'rooms', roomCode, 'setlists'),
          where('roomCode', '==', roomCode),
          limit(50)
        )
      );
      const cachedAt = saveCachedRoom(roomCode, roomStateRef.current);
      setLastCachedAt(cachedAt);
      return true;
    } catch {
      return false;
    }
  }, [applyRoomDoc]);

  return {
    identity,
    roomState,
    syncStatus,
    isOnline,
    lastCachedAt,
    lastSyncEventId,
    authReady,
    authUser,
    isAuthorizedDirector,
    isRoomOwnerOrAdmin,
    signInDirector,
    signOutDirector,
    lockThisDevice,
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
    unlockDirectorWithPin,
    configureDirectorPin,
  };
}

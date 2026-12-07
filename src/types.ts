export type LiturgicalCategory =
  | 'Entrance'
  | 'Mass Parts'
  | 'Offertory'
  | 'Communion'
  | 'Recessional';

export interface Stanza {
  id: string;
  label?: string;
  lines: string[];
  isRefrain?: boolean;
  isDescant?: boolean;
}

export interface Song {
  id: string;
  title: string;
  category: LiturgicalCategory;
  pdfPage?: number;
  keySignature?: string;
  tempoNote?: string;
  stanzas: Stanza[];
}

export interface SetlistItem {
  id: string;
  songId: string;
  partLabel: string;
  notes?: string;
}

export interface Setlist {
  id: string;
  name: string;
  occasion: string;
  updatedAt: string;
  items: SetlistItem[];
}

export type ClientRole = 'director' | 'member';

export interface ConnectedParticipant {
  clientId: string;
  name: string;
  role: ClientRole;
  joinedAt: string;
}

export interface LiveCue {
  id: string;
  text: string;
  issuedAt: string;
}

export interface RoomState {
  roomCode: string;
  roomExists: boolean;
  ownerUid: string | null;
  songs: Song[];
  setlists: Setlist[];
  activeSetlistId: string;
  liveSongId: string;
  liveStanzaIndex: number;
  liveCue: LiveCue | null;
  hasDirectorPin: boolean;
  pinVersion: number;
  updatedAt: string;
  participants: ConnectedParticipant[];
}

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

export type PresenceServerEvent =
  | {
      type: 'presence:updated';
      payload: {
        participants: ConnectedParticipant[];
      };
    }
  | {
      type: 'stage:nudge';
      payload: {
        roomCode: string;
        seq: number;
      };
    }
  | {
      type: 'presence:pong';
      payload: {
        ts: number;
      };
    };

export type PresenceClientEvent =
  | {
      type: 'presence:join';
      payload: {
        roomCode: string;
        clientId: string;
        name: string;
        role: ClientRole;
      };
    }
  | {
      type: 'presence:update';
      payload: {
        name: string;
        role: ClientRole;
      };
    }
  | {
      type: 'stage:nudge';
      payload: {
        roomCode: string;
        seq: number;
      };
    }
  | {
      type: 'presence:ping';
      payload: {
        ts: number;
      };
    };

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
  tempoNote?: string;
  keySignature?: string;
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
  songs: Song[];
  setlists: Setlist[];
  activeSetlistId: string;
  liveSongId: string;
  liveStanzaIndex: number;
  liveCue: LiveCue | null;
  directorPinHash?: string;
  hasDirectorPin: boolean;
  updatedAt: string;
  participants: ConnectedParticipant[];
}

export type ServerEvent =
  | { type: 'room:state'; payload: RoomState }
  | {
      type: 'live:updated';
      payload: {
        liveSongId: string;
        liveStanzaIndex: number;
        liveCue: LiveCue | null;
        activeSetlistId: string;
        updatedAt: string;
      };
    }
  | {
      type: 'catalog:updated';
      payload: {
        songs: Song[];
        setlists: Setlist[];
        activeSetlistId: string;
        updatedAt: string;
      };
    }
  | {
      type: 'presence:updated';
      payload: {
        participants: ConnectedParticipant[];
      };
    }
  | {
      type: 'error';
      payload: { message: string };
    };

export type ClientEvent =
  | {
      type: 'room:join';
      payload: {
        roomCode: string;
        clientId: string;
        name: string;
        role: ClientRole;
      };
    }
  | {
      type: 'role:update';
      payload: {
        role: ClientRole;
        name: string;
      };
    }
  | {
      type: 'director:push_live';
      payload: {
        liveSongId: string;
        liveStanzaIndex: number;
        activeSetlistId?: string;
      };
    }
  | {
      type: 'director:push_stanza';
      payload: {
        liveStanzaIndex: number;
      };
    }
  | {
      type: 'director:push_cue';
      payload: {
        text: string | null;
      };
    }
  | {
      type: 'director:set_active_setlist';
      payload: {
        activeSetlistId: string;
        pushFirstSong?: boolean;
      };
    }
  | {
      type: 'setlist:save';
      payload: {
        setlist: Setlist;
      };
    }
  | {
      type: 'setlist:delete';
      payload: {
        setlistId: string;
      };
    }
  | {
      type: 'song:save';
      payload: {
        song: Song;
      };
    }
  | {
      type: 'song:delete';
      payload: {
        songId: string;
      };
    };

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ListMusic,
  Maximize2,
  Minimize2,
  Moon,
  Radio,
  Send,
  Sun,
  SunMedium,
  X,
} from 'lucide-react';
import { QUICK_CUES } from '../data/massSongs';
import type { ClientRole, RoomState, Song } from '../types';
import type { SyncStatus } from '../hooks/useChoirSync';

export type FontScale = 'sm' | 'md' | 'lg' | 'xl';

const FONT_SCALE_CLASSES: Record<FontScale, string> = {
  sm: 'text-lg md:text-xl leading-relaxed',
  md: 'text-xl md:text-2xl leading-[1.7]',
  lg: 'text-2xl md:text-[1.75rem] leading-[1.65]',
  xl: 'text-[1.65rem] md:text-[2.1rem] leading-[1.6]',
};

const FONT_ORDER: FontScale[] = ['sm', 'md', 'lg', 'xl'];

interface LiveStageViewProps {
  roomState: RoomState;
  role: ClientRole;
  syncStatus: SyncStatus;
  lastSyncEventId: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  onToggleWakeLock: () => void;
  onPushLiveSong: (songId: string, stanzaIndex?: number, setlistId?: string) => void;
  onPushStanza: (stanzaIndex: number) => void;
  onPushCue: (text: string | null) => void;
  onSelectSetlist: (setlistId: string, pushFirst?: boolean) => void;
  onNavigateToSession: () => void;
}

export const LiveStageView: React.FC<LiveStageViewProps> = ({
  roomState,
  role,
  syncStatus,
  lastSyncEventId,
  darkMode,
  onToggleDarkMode,
  wakeLockSupported,
  wakeLockActive,
  onToggleWakeLock,
  onPushLiveSong,
  onPushStanza,
  onPushCue,
  onSelectSetlist,
  onNavigateToSession,
}) => {
  const [fontScale, setFontScale] = useState<FontScale>(() => {
    const saved = localStorage.getItem('canticle_font_scale') as FontScale | null;
    return saved && FONT_ORDER.includes(saved) ? saved : 'md';
  });
  const [focusMode, setFocusMode] = useState(false);
  const [browsingSongId, setBrowsingSongId] = useState<string | null>(null);
  const [previewBeforePush, setPreviewBeforePush] = useState(false);
  const [customCue, setCustomCue] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const stanzaRefs = useRef<Array<HTMLDivElement | null>>([]);
  const isDirector = role === 'director';

  useEffect(() => {
    try {
      localStorage.setItem('canticle_font_scale', fontScale);
    } catch {
      // ignore
    }
  }, [fontScale]);

  const activeSetlist = useMemo(() => {
    return (
      roomState.setlists.find((sl) => sl.id === roomState.activeSetlistId) || roomState.setlists[0]
    );
  }, [roomState.setlists, roomState.activeSetlistId]);

  const liveSong: Song = useMemo(() => {
    return (
      roomState.songs.find((s) => s.id === roomState.liveSongId) ||
      roomState.songs[0]
    );
  }, [roomState.songs, roomState.liveSongId]);

  const displayedSong: Song = useMemo(() => {
    if (!browsingSongId) return liveSong;
    return roomState.songs.find((s) => s.id === browsingSongId) || liveSong;
  }, [browsingSongId, liveSong, roomState.songs]);

  const isViewingLiveSong = displayedSong.id === liveSong.id;

  const currentSetlistEntry = useMemo(() => {
    return activeSetlist?.items.find((item) => item.songId === displayedSong.id) || null;
  }, [activeSetlist, displayedSong.id]);

  const liveSetlistIndex = useMemo(() => {
    if (!activeSetlist) return -1;
    return activeSetlist.items.findIndex((item) => item.songId === liveSong.id);
  }, [activeSetlist, liveSong.id]);

  // Auto-return to live song if director pushes a new hymn while member is following
  useEffect(() => {
    if (!isDirector) {
      setBrowsingSongId(null);
    }
  }, [roomState.liveSongId, lastSyncEventId, isDirector]);

  const clampedLiveStanzaIndex = Math.max(
    0,
    Math.min(Math.max(0, liveSong.stanzas.length - 1), roomState.liveStanzaIndex)
  );

  // Smooth scroll active stanza into view on live update & when waking from mobile screen lock
  useEffect(() => {
    if (!isViewingLiveSong) return;

    const scrollToActiveStanza = (instant = false) => {
      if (document.visibilityState === 'hidden') return;
      const target = stanzaRefs.current[clampedLiveStanzaIndex];
      if (!target) return;
      const reduced = instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'center',
      });
    };

    scrollToActiveStanza(false);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        window.requestAnimationFrame(() => scrollToActiveStanza(false));
      }
    };

    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [clampedLiveStanzaIndex, roomState.liveSongId, lastSyncEventId, isViewingLiveSong]);

  // Keyboard navigation for Directors (ArrowUp / ArrowDown / Space for stanzas, [ / ] for hymns)
  useEffect(() => {
    if (!isDirector) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        const nextIdx = Math.min(liveSong.stanzas.length - 1, roomState.liveStanzaIndex + 1);
        if (nextIdx !== roomState.liveStanzaIndex) {
          onPushStanza(nextIdx);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        const prevIdx = Math.max(0, roomState.liveStanzaIndex - 1);
        if (prevIdx !== roomState.liveStanzaIndex) {
          onPushStanza(prevIdx);
        }
      } else if (e.key === ']') {
        if (activeSetlist && liveSetlistIndex >= 0 && liveSetlistIndex < activeSetlist.items.length - 1) {
          e.preventDefault();
          const nextItem = activeSetlist.items[liveSetlistIndex + 1];
          setBrowsingSongId(null);
          onPushLiveSong(nextItem.songId, 0, activeSetlist.id);
        }
      } else if (e.key === '[') {
        if (activeSetlist && liveSetlistIndex > 0) {
          e.preventDefault();
          const prevItem = activeSetlist.items[liveSetlistIndex - 1];
          setBrowsingSongId(null);
          onPushLiveSong(prevItem.songId, 0, activeSetlist.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isDirector,
    liveSong.stanzas.length,
    roomState.liveStanzaIndex,
    activeSetlist,
    liveSetlistIndex,
    onPushStanza,
    onPushLiveSong,
  ]);

  const adjustFont = (delta: number) => {
    const idx = FONT_ORDER.indexOf(fontScale);
    const next = FONT_ORDER[Math.max(0, Math.min(FONT_ORDER.length - 1, idx + delta))];
    setFontScale(next);
  };

  const handleSetlistSongClick = (songId: string) => {
    if (isDirector && !previewBeforePush) {
      setBrowsingSongId(null);
      onPushLiveSong(songId, 0, activeSetlist?.id);
    } else {
      setBrowsingSongId(songId === liveSong.id ? null : songId);
    }
    setMobileDrawerOpen(false);
  };

  const handleStepSong = (delta: number) => {
    if (!activeSetlist || activeSetlist.items.length === 0) return;
    const baseIdx = liveSetlistIndex >= 0 ? liveSetlistIndex : 0;
    const nextIdx = Math.max(0, Math.min(activeSetlist.items.length - 1, baseIdx + delta));
    const targetItem = activeSetlist.items[nextIdx];
    if (!targetItem) return;

    if (isDirector) {
      setBrowsingSongId(null);
      onPushLiveSong(targetItem.songId, 0, activeSetlist.id);
    } else {
      setBrowsingSongId(targetItem.songId === liveSong.id ? null : targetItem.songId);
    }
  };

  const handleSendCustomCue = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customCue.trim();
    if (!trimmed) return;
    onPushCue(trimmed);
    setCustomCue('');
  };

  const renderSetlistRail = () => (
    <div className="flex flex-col h-full">
      <div className="pb-4 border-b border-[#E4DDD1] dark:border-[#2C2825]">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="active-setlist-select"
            className="text-xs font-medium text-[#6B6359] dark:text-[#A39A8E]"
          >
            Order of Mass
          </label>
          <span className="text-xs font-mono tabular-nums text-[#6B6359] dark:text-[#A39A8E]">
            {activeSetlist?.items.length || 0} hymns
          </span>
        </div>

        {isDirector ? (
          <select
            id="active-setlist-select"
            value={activeSetlist?.id || ''}
            onChange={(e) => onSelectSetlist(e.target.value, true)}
            className="mt-2 w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 py-2 text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] focus:outline-none focus:ring-2 focus:ring-[#7F1D1D]/40 dark:focus:ring-[#D4A259]/40"
          >
            {roomState.setlists.map((sl) => (
              <option key={sl.id} value={sl.id}>
                {sl.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="mt-1 font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F1E8]">
            {activeSetlist?.name}
          </p>
        )}

        {activeSetlist?.occasion && (
          <p className="mt-1 text-xs text-[#6B6359] dark:text-[#A39A8E]">
            {activeSetlist.occasion}
          </p>
        )}

        {isDirector && (
          <label className="mt-3 flex items-center gap-2.5 text-xs text-[#57534E] dark:text-[#B6AEA2] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={previewBeforePush}
              onChange={(e) => setPreviewBeforePush(e.target.checked)}
              className="h-4 w-4 rounded border-[#C7BEB0] text-[#7F1D1D] focus:ring-[#7F1D1D]"
            />
            <span>Preview hymn locally before pushing</span>
          </label>
        )}
      </div>

      <ol className="mt-3 space-y-1 flex-1 overflow-y-auto pr-1">
        {activeSetlist?.items.map((item, idx) => {
          const song = roomState.songs.find((s) => s.id === item.songId);
          if (!song) return null;
          const isLive = song.id === liveSong.id;
          const isSelected = song.id === displayedSong.id;

          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => handleSetlistSongClick(song.id)}
                className={`w-full text-left px-3 py-2.5 min-h-[52px] rounded-lg transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#F0EAE0] dark:bg-[#23201C] text-[#1C1917] dark:text-[#F5F1E8]'
                    : 'text-[#44403C] dark:text-[#C5BEB3] hover:bg-[#F5F1E9] dark:hover:bg-[#1B1917]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <span
                      className={`font-mono text-xs tabular-nums shrink-0 ${
                        isLive
                          ? 'text-[#7F1D1D] dark:text-[#D4A259] font-semibold'
                          : 'text-[#857D72] dark:text-[#78716C]'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-sm font-medium truncate">{song.title}</span>
                  </div>
                  {isLive && (
                    <span className="text-[11px] font-medium text-[#7F1D1D] dark:text-[#D4A259] shrink-0">
                      Live
                    </span>
                  )}
                </div>
                <div className="mt-0.5 pl-6 text-xs text-[#6B6359] dark:text-[#968D81] truncate">
                  {item.partLabel}
                  {song.keySignature ? ` · ${song.keySignature}` : ''}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );

  return (
    <div
      className={
        focusMode
          ? 'fixed inset-0 z-50 overflow-y-auto bg-[#FAF8F4] dark:bg-[#121110] px-4 py-6 md:px-10'
          : 'mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-8 py-5 md:py-8'
      }
    >
      {/* Compact Utility Ribbon above stage */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4DDD1] dark:border-[#2C2825]">
        <div className="flex items-center gap-3 min-w-0">
          {!focusMode && (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] whitespace-nowrap shrink-0"
            >
              <ListMusic className="w-4 h-4" />
              Setlist
            </button>
          )}
          <button
            type="button"
            onClick={onNavigateToSession}
            className="text-left min-w-0 group cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs text-[#6B6359] dark:text-[#A39A8E]">
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  syncStatus === 'connected'
                    ? 'text-[#7F1D1D] dark:text-[#D4A259]'
                    : 'text-[#857D72]'
                }`}
              />
              <span className="font-mono tabular-nums font-medium text-[#1C1917] dark:text-[#F5F1E8] group-hover:underline">
                {roomState.roomCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {syncStatus === 'connected'
                  ? `Synced (${Math.max(1, roomState.participants.length)} active)`
                  : syncStatus === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Offline copy active'}
              </span>
            </div>
          </button>
        </div>

        {/* Reading ergonomics controls */}
        <div className="flex items-center gap-1.5">
          <div
            className="inline-flex items-center rounded-lg border border-[#E4DDD1] dark:border-[#2C2825] bg-[#F5F1E9] dark:bg-[#1B1917] p-0.5"
            role="group"
            aria-label="Lyrics text size"
          >
            <button
              type="button"
              onClick={() => adjustFont(-1)}
              disabled={fontScale === FONT_ORDER[0]}
              aria-label="Decrease lyrics size"
              className="min-h-[38px] min-w-[38px] px-2 text-xs font-medium rounded-md text-[#44403C] dark:text-[#D6CFC5] hover:bg-[#FAF8F4] dark:hover:bg-[#26231F] disabled:opacity-35 cursor-pointer"
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => adjustFont(1)}
              disabled={fontScale === FONT_ORDER[FONT_ORDER.length - 1]}
              aria-label="Increase lyrics size"
              className="min-h-[38px] min-w-[38px] px-2 text-sm font-medium rounded-md text-[#44403C] dark:text-[#D6CFC5] hover:bg-[#FAF8F4] dark:hover:bg-[#26231F] disabled:opacity-35 cursor-pointer"
            >
              A+
            </button>
          </div>

          {wakeLockSupported && (
            <button
              type="button"
              onClick={onToggleWakeLock}
              aria-pressed={wakeLockActive}
              title={wakeLockActive ? 'Screen wake lock active' : 'Keep screen awake during Mass'}
              className={`min-h-[40px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                wakeLockActive
                  ? 'border-[#7F1D1D] bg-[#7F1D1D]/10 text-[#7F1D1D] dark:border-[#D4A259] dark:bg-[#D4A259]/15 dark:text-[#D4A259]'
                  : 'border-[#E4DDD1] dark:border-[#2C2825] text-[#57534E] dark:text-[#B6AEA2] hover:bg-[#F5F1E9] dark:hover:bg-[#1B1917]'
              }`}
            >
              <SunMedium className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{wakeLockActive ? 'Awake' : 'Keep Awake'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to missal light theme' : 'Switch to sanctuary dark theme'}
            title={darkMode ? 'Light Missal Theme' : 'Sanctuary Dark Theme'}
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-[#E4DDD1] dark:border-[#2C2825] text-[#57534E] dark:text-[#B6AEA2] hover:bg-[#F5F1E9] dark:hover:bg-[#1B1917] inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden md:inline whitespace-nowrap">
              {darkMode ? 'Light' : 'Sanctuary Dark'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFocusMode((prev) => !prev)}
            aria-label={focusMode ? 'Exit stage focus view' : 'Enter stage focus view'}
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-[#E4DDD1] dark:border-[#2C2825] text-[#57534E] dark:text-[#B6AEA2] hover:bg-[#F5F1E9] dark:hover:bg-[#1B1917] inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            {focusMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden md:inline whitespace-nowrap">
              {focusMode ? 'Exit Focus' : 'Stage Focus'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Responsive Stage Grid */}
      <div
        className={`mt-6 grid gap-8 items-start ${
          focusMode
            ? 'max-w-3xl mx-auto grid-cols-1'
            : isDirector
              ? 'grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_280px]'
              : 'grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]'
        }`}
      >
        {/* Left Setlist Column (Desktop) */}
        {!focusMode && (
          <aside className="hidden lg:block sticky top-20 max-h-[calc(100vh-7rem)] overflow-hidden pr-5 border-r border-[#E4DDD1] dark:border-[#2C2825]">
            {renderSetlistRail()}
          </aside>
        )}

        {/* Center Lyric Reading Column */}
        <article className="min-w-0 max-w-2xl mx-auto w-full pb-28 lg:pb-16">
          {/* Preview / Return to Live Banner */}
          {!isViewingLiveSong && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D8D0C2] dark:border-[#342E28] bg-[#F2EEE6] dark:bg-[#1D1B18] px-4 py-3">
              <div className="flex items-center gap-2 text-sm text-[#44403C] dark:text-[#D6CFC5]">
                <Eye className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259] shrink-0" />
                <span>
                  Previewing locally — choir is currently on{' '}
                  <strong className="font-semibold text-[#1C1917] dark:text-[#F5F1E8]">
                    {liveSong.title}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isDirector && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = displayedSong.id;
                      setBrowsingSongId(null);
                      onPushLiveSong(targetId, 0, activeSetlist?.id);
                    }}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    Push This Hymn Live
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBrowsingSongId(null)}
                  className="min-h-[38px] px-3 rounded-lg border border-[#C7BEB0] dark:border-[#3F3932] text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#FAF8F4] dark:hover:bg-[#26231F] whitespace-nowrap cursor-pointer"
                >
                  Return to Live
                </button>
              </div>
            </div>
          )}

          {/* Live Conductor Cue Strip */}
          {roomState.liveCue && isViewingLiveSong && (
            <div
              role="status"
              aria-live="polite"
              className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-[#7F1D1D]/25 dark:border-[#D4A259]/35 bg-[#7F1D1D]/[0.06] dark:bg-[#D4A259]/[0.11] px-4 py-3"
            >
              <div className="min-w-0">
                <span className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
                  Director Cue
                </span>
                <p className="mt-0.5 text-base font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  {roomState.liveCue.text}
                </p>
              </div>
              {isDirector && (
                <button
                  type="button"
                  onClick={() => onPushCue(null)}
                  aria-label="Clear conductor cue"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#7F1D1D] dark:text-[#D4A259] hover:bg-[#7F1D1D]/10 dark:hover:bg-[#D4A259]/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Editorial Hymn Header */}
          <header className="pb-6 border-b border-[#E4DDD1] dark:border-[#2C2825]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B6359] dark:text-[#A39A8E]">
              <span className="font-medium text-[#7F1D1D] dark:text-[#D4A259]">
                {currentSetlistEntry?.partLabel || displayedSong.category}
              </span>
              {displayedSong.keySignature && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Key of {displayedSong.keySignature}</span>
                </>
              )}
              {displayedSong.tempoNote && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{displayedSong.tempoNote}</span>
                </>
              )}
              {displayedSong.pdfPage && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Booklet p. {displayedSong.pdfPage}</span>
                </>
              )}
            </div>

            <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-[2.6rem] font-medium tracking-tight text-[#1C1917] dark:text-[#F5F1E8] leading-tight">
              {displayedSong.title}
            </h1>

            {currentSetlistEntry?.notes && (
              <p className="mt-2.5 text-sm text-[#57534E] dark:text-[#B6AEA2] italic">
                Choir note: {currentSetlistEntry.notes}
              </p>
            )}
          </header>

          {/* Stanza-by-Stanza Lyrics */}
          <div className="mt-6 space-y-5">
            {displayedSong.stanzas.map((stanza, index) => {
              const isActiveStanza = isViewingLiveSong && index === clampedLiveStanzaIndex;
              return (
                <div
                  key={stanza.id}
                  ref={(el) => {
                    stanzaRefs.current[index] = el;
                  }}
                  onClick={() => {
                    if (isDirector && isViewingLiveSong) {
                      onPushStanza(index);
                    }
                  }}
                  role={isDirector && isViewingLiveSong ? 'button' : undefined}
                  tabIndex={isDirector && isViewingLiveSong ? 0 : undefined}
                  onKeyDown={(e) => {
                    if (
                      isDirector &&
                      isViewingLiveSong &&
                      (e.key === 'Enter' || e.key === ' ')
                    ) {
                      e.preventDefault();
                      onPushStanza(index);
                    }
                  }}
                  className={`rounded-xl px-5 py-5 sm:px-6 sm:py-6 transition-colors duration-200 ${
                    isActiveStanza
                      ? 'bg-[#F2EEE6] dark:bg-[#1E1B18] border border-[#D8CFC0] dark:border-[#3A332C]'
                      : 'border border-transparent hover:border-[#EAE3D7] dark:hover:border-[#24211D]'
                  } ${isDirector && isViewingLiveSong ? 'cursor-pointer' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span
                        className={`font-mono tabular-nums ${
                          isActiveStanza
                            ? 'text-[#7F1D1D] dark:text-[#D4A259] font-semibold'
                            : 'text-[#857D72] dark:text-[#78716C]'
                        }`}
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      {stanza.label && (
                        <span
                          className={`font-medium ${
                            stanza.isDescant
                              ? 'text-[#7F1D1D] dark:text-[#D4A259]'
                              : isActiveStanza
                                ? 'text-[#44403C] dark:text-[#E7E0D4]'
                                : 'text-[#78716C] dark:text-[#8E867B]'
                          }`}
                        >
                          {stanza.label}
                        </span>
                      )}
                    </div>
                    {isActiveStanza && (
                      <span className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
                        Now Singing
                      </span>
                    )}
                  </div>

                  <div
                    className={`font-hymn space-y-1.5 ${FONT_SCALE_CLASSES[fontScale]} ${
                      stanza.isRefrain ? 'font-medium' : 'font-normal'
                    } ${stanza.isDescant ? 'italic' : ''} ${
                      isActiveStanza
                        ? 'text-[#1C1917] dark:text-[#FAF7F0]'
                        : 'text-[#3F3B37] dark:text-[#C5BEB2]'
                    }`}
                  >
                    {stanza.lines.map((line, lineIdx) => (
                      <p key={lineIdx}>{line}</p>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Setlist Step Navigation */}
          <footer className="mt-10 pt-6 border-t border-[#E4DDD1] dark:border-[#2C2825] flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => handleStepSong(-1)}
              disabled={liveSetlistIndex <= 0}
              className="min-h-[44px] px-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] disabled:opacity-35 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous Hymn
            </button>
            <button
              type="button"
              onClick={() => handleStepSong(1)}
              disabled={!activeSetlist || liveSetlistIndex >= activeSetlist.items.length - 1}
              className="min-h-[44px] px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium hover:opacity-90 disabled:opacity-35 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              Next Hymn
              <ChevronRight className="w-4 h-4" />
            </button>
          </footer>
        </article>

        {/* Right Director Control Rail (Desktop) */}
        {!focusMode && isDirector && (
          <aside className="hidden lg:block sticky top-20 pl-5 border-l border-[#E4DDD1] dark:border-[#2C2825] space-y-6">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="font-sans text-xs font-semibold text-[#6B6359] dark:text-[#A39A8E]">
                  Live Stanza Control
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#6B6359] dark:text-[#A39A8E]">
                  {roomState.liveStanzaIndex + 1} / {liveSong.stanzas.length}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onPushStanza(Math.max(0, roomState.liveStanzaIndex - 1))}
                  disabled={roomState.liveStanzaIndex === 0}
                  className="min-h-[44px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] disabled:opacity-35 cursor-pointer"
                >
                  Prev Stanza
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPushStanza(
                      Math.min(liveSong.stanzas.length - 1, roomState.liveStanzaIndex + 1)
                    )
                  }
                  disabled={roomState.liveStanzaIndex >= liveSong.stanzas.length - 1}
                  className="min-h-[44px] rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium hover:bg-[#691616] dark:hover:bg-[#E1B26D] disabled:opacity-35 cursor-pointer"
                >
                  Next Stanza
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-1.5">
                {liveSong.stanzas.map((st, idx) => {
                  const active = idx === roomState.liveStanzaIndex;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setBrowsingSongId(null);
                        onPushStanza(idx);
                      }}
                      className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors truncate cursor-pointer ${
                        active
                          ? 'bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] font-medium'
                          : 'bg-[#F2EEE6] dark:bg-[#1B1917] text-[#44403C] dark:text-[#C5BEB2] hover:bg-[#EAE3D7] dark:hover:bg-[#26231F]'
                      }`}
                    >
                      <span className="font-mono tabular-nums mr-1.5 opacity-75">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {st.label || `Stanza ${idx + 1}`}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2.5 text-[11px] text-[#78716C] dark:text-[#8E867B]">
                Shortcuts: ↑ / ↓ stanzas · [ / ] hymns
              </p>
            </div>

            <div className="pt-5 border-t border-[#E4DDD1] dark:border-[#2C2825]">
              <div className="flex items-center justify-between">
                <h2 className="font-sans text-xs font-semibold text-[#6B6359] dark:text-[#A39A8E]">
                  Push Conductor Cue
                </h2>
                {roomState.liveCue && (
                  <button
                    type="button"
                    onClick={() => onPushCue(null)}
                    className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {QUICK_CUES.map((cue) => {
                  const isCurrent = roomState.liveCue?.text === cue;
                  return (
                    <button
                      key={cue}
                      type="button"
                      onClick={() => onPushCue(isCurrent ? null : cue)}
                      className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110]'
                          : 'border border-[#DDD5C7] dark:border-[#322D28] text-[#44403C] dark:text-[#D6CFC5] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18]'
                      }`}
                    >
                      {cue}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSendCustomCue} className="mt-3 flex gap-1.5">
                <input
                  type="text"
                  value={customCue}
                  onChange={(e) => setCustomCue(e.target.value)}
                  placeholder="Custom cue to choir..."
                  maxLength={100}
                  className="min-w-0 flex-1 min-h-[40px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-xs text-[#1C1917] dark:text-[#F5F1E8] placeholder:text-[#8E867B] focus:outline-none focus:ring-2 focus:ring-[#7F1D1D]/40 dark:focus:ring-[#D4A259]/40"
                />
                <button
                  type="submit"
                  aria-label="Send custom cue"
                  className="min-h-[40px] min-w-[40px] rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] flex items-center justify-center hover:opacity-90 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Director Quick Controls Strip (sits cleanly above bottom nav on small screens) */}
      {!focusMode && isDirector && (
        <div className="lg:hidden fixed bottom-[58px] left-0 right-0 z-30 border-t border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4]/95 dark:bg-[#151412]/95 backdrop-blur-md px-3 py-2">
          <div className="flex items-center justify-between gap-2 max-w-lg mx-auto">
            <button
              type="button"
              onClick={() => onPushStanza(Math.max(0, roomState.liveStanzaIndex - 1))}
              disabled={roomState.liveStanzaIndex === 0}
              className="flex-1 min-h-[40px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8] disabled:opacity-35"
            >
              Prev Stanza
            </button>
            <span className="font-mono text-xs tabular-nums text-[#6B6359] dark:text-[#A39A8E] px-1">
              {roomState.liveStanzaIndex + 1}/{liveSong.stanzas.length}
            </span>
            <button
              type="button"
              onClick={() =>
                onPushStanza(Math.min(liveSong.stanzas.length - 1, roomState.liveStanzaIndex + 1))
              }
              disabled={roomState.liveStanzaIndex >= liveSong.stanzas.length - 1}
              className="flex-1 min-h-[40px] rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-xs font-medium disabled:opacity-35"
            >
              Next Stanza
            </button>
          </div>
        </div>
      )}

      {/* Mobile Setlist Slide-Over Sheet */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center sm:justify-center"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[82vh] rounded-t-2xl sm:rounded-2xl bg-[#FAF8F4] dark:bg-[#181614] border-t sm:border border-[#E4DDD1] dark:border-[#2C2825] p-5 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-2">
              <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                Active Setlist
              </h2>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close setlist drawer"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#6B6359] dark:text-[#A39A8E]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderSetlistRail()}</div>
          </div>
        </div>
      )}
    </div>
  );
};

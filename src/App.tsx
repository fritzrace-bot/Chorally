import React, { useEffect, useState } from 'react';
import { BookOpen, ListMusic, Lock, Radio, Users, WifiOff, X } from 'lucide-react';
import { HymnalView } from './components/HymnalView';
import { LiveStageView } from './components/LiveStageView';
import { SessionView } from './components/SessionView';
import { SetlistBuilderView } from './components/SetlistBuilderView';
import { useChoirSync } from './hooks/useChoirSync';
import { useWakeLock } from './hooks/usePWAInstall';
import type { Song } from './types';

type ActiveTab = 'live' | 'setlists' | 'hymnal' | 'session';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('canticle_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  const {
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
  } = useChoirSync();

  const wakeLock = useWakeLock();

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('canticle_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  const handleRequestDirectorMode = () => {
    if (identity.role === 'director') {
      updateProfile({ role: 'member' });
      return;
    }
    if (roomState.hasDirectorPin && isOnline) {
      setPinEntry('');
      setPinError(null);
      setPinModalOpen(true);
      return;
    }
    updateProfile({ role: 'director' });
  };

  const handleVerifyPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingPin(true);
    setPinError(null);
    const ok = await verifyDirectorPin(pinEntry);
    setVerifyingPin(false);
    if (ok) {
      setPinModalOpen(false);
      setPinEntry('');
      updateProfile({ role: 'director' });
    } else {
      setPinError('Incorrect Director PIN. Please try again.');
    }
  };

  const handleAddSongToActiveSetlist = (song: Song) => {
    const active = roomState.setlists.find((sl) => sl.id === roomState.activeSetlistId);
    if (!active) return;
    saveSetlist({
      ...active,
      updatedAt: new Date().toISOString(),
      items: [
        ...active.items,
        {
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          songId: song.id,
          partLabel: song.category === 'Mass Parts' ? 'Mass Part' : song.category,
        },
      ],
    });
  };

  const handlePushFromHymnal = (songId: string) => {
    pushLiveSong(songId, 0);
    setActiveTab('live');
  };

  const handlePushSongFromSetlist = (songId: string, setlistId: string) => {
    pushLiveSong(songId, 0, setlistId);
    setActiveTab('live');
  };

  const navItems: Array<{ id: ActiveTab; label: string; mobileLabel: string; icon: React.ReactNode }> = [
    {
      id: 'live',
      label: 'Live Hymn',
      mobileLabel: 'Live',
      icon: <Radio className="w-[19px] h-[19px]" />,
    },
    {
      id: 'setlists',
      label: 'Setlists',
      mobileLabel: 'Setlists',
      icon: <ListMusic className="w-[19px] h-[19px]" />,
    },
    {
      id: 'hymnal',
      label: 'Hymnal',
      mobileLabel: 'Hymnal',
      icon: <BookOpen className="w-[19px] h-[19px]" />,
    },
    {
      id: 'session',
      label: 'Session',
      mobileLabel: 'Session',
      icon: <Users className="w-[19px] h-[19px]" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-[#1C1917] dark:bg-[#121110] dark:text-[#F5F1E8] transition-colors duration-200">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4]/95 dark:bg-[#121110]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1380px] h-12 md:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className="font-serif text-xl md:text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F1E8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Chorally
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 h-full"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#7F1D1D] dark:border-[#D4A259] text-[#1C1917] dark:text-[#F5F1E8]'
                      : 'border-transparent text-[#6B6359] dark:text-[#A39A8E] hover:text-[#1C1917] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleRequestDirectorMode}
              className={`min-h-[36px] md:min-h-[40px] px-3.5 md:px-4 rounded-lg text-xs md:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                identity.role === 'director'
                  ? 'bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] hover:bg-[#691616] dark:hover:bg-[#E1B26D]'
                  : 'bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] hover:opacity-90'
              }`}
            >
              {identity.role === 'director' ? 'Exit Director' : 'Director Mode'}
            </button>
          </div>
        </div>
      </header>

      {/* Non-intrusive Offline Banner when disconnected */}
      {!isOnline && (
        <div
          role="status"
          className="border-b border-[#D8CFC0] dark:border-[#3A332C] bg-[#F2EEE6] dark:bg-[#1D1A16] px-4 py-2"
        >
          <div className="mx-auto max-w-[1380px] flex items-center justify-center gap-2 text-xs text-[#44403C] dark:text-[#E7E0D4]">
            <WifiOff className="w-3.5 h-3.5 text-[#7F1D1D] dark:text-[#D4A259] shrink-0" />
            <span>
              Offline Mode — All {roomState.songs.length} Mass hymns and setlists are running from
              local device storage.
            </span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === 'live' && (
          <LiveStageView
            roomState={roomState}
            role={identity.role}
            syncStatus={syncStatus}
            lastSyncEventId={lastSyncEventId}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            wakeLockSupported={wakeLock.isSupported}
            wakeLockActive={wakeLock.isActive}
            onToggleWakeLock={() => void wakeLock.toggle()}
            onPushLiveSong={pushLiveSong}
            onPushStanza={pushStanza}
            onPushCue={pushCue}
            onSelectSetlist={setActiveSetlist}
            onNavigateToSession={() => setActiveTab('session')}
          />
        )}

        {activeTab === 'setlists' && (
          <SetlistBuilderView
            roomState={roomState}
            role={identity.role}
            onSetActiveSetlist={setActiveSetlist}
            onSaveSetlist={saveSetlist}
            onDeleteSetlist={deleteSetlist}
            onPushSongFromSetlist={handlePushSongFromSetlist}
            onRequestDirectorMode={handleRequestDirectorMode}
          />
        )}

        {activeTab === 'hymnal' && (
          <HymnalView
            roomState={roomState}
            role={identity.role}
            onPushLiveSong={handlePushFromHymnal}
            onAddSongToActiveSetlist={handleAddSongToActiveSetlist}
            onSaveSong={saveSong}
            onDeleteSong={deleteSong}
          />
        )}

        {activeTab === 'session' && (
          <SessionView
            roomState={roomState}
            identity={identity}
            syncStatus={syncStatus}
            lastCachedAt={lastCachedAt}
            wakeLockSupported={wakeLock.isSupported}
            wakeLockActive={wakeLock.isActive}
            onToggleWakeLock={() => void wakeLock.toggle()}
            onUpdateProfile={updateProfile}
            onRequestDirectorMode={handleRequestDirectorMode}
            onSwitchRoom={switchRoom}
            onRefreshOfflineCache={refreshOfflineCache}
            onConfigurePin={configureDirectorPin}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (<= 56px height to stay well within 15% sticky cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4]/95 dark:bg-[#121110]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-[#7F1D1D] dark:text-[#D4A259]'
                    : 'text-[#6B6359] dark:text-[#968D81]'
                }`}
              >
                {item.icon}
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Director PIN Entry Modal */}
      {pinModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="director-pin-title"
        >
          <form
            onSubmit={handleVerifyPinSubmit}
            className="w-full max-w-sm rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4] dark:bg-[#181614] p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                <h2
                  id="director-pin-title"
                  className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F1E8]"
                >
                  Enter Director PIN
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                aria-label="Cancel PIN entry"
                className="min-h-[40px] min-w-[40px] -mt-1 -mr-1 flex items-center justify-center text-[#6B6359]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-[#6B6359] dark:text-[#A39A8E]">
              Room <span className="font-mono">{roomState.roomCode}</span> requires a PIN to push
              live lyrics and edit setlists.
            </p>

            <input
              type="password"
              autoFocus
              required
              value={pinEntry}
              onChange={(e) => setPinEntry(e.target.value)}
              placeholder="Director PIN"
              className="mt-4 w-full min-h-[44px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3.5 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
            />

            {pinError && (
              <p className="mt-2 text-xs text-[#7F1D1D] dark:text-[#F87171]">{pinError}</p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="min-h-[42px] px-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyingPin}
                className="min-h-[42px] px-4 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium disabled:opacity-50"
              >
                {verifyingPin ? 'Verifying...' : 'Unlock Director'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

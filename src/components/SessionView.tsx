import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  HardDrive,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  SunMedium,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { AuthUserSummary, ClientRole, RoomState } from '../types';
import type { SyncStatus } from '../hooks/useChoirSync';
import { PWAInstallButton } from './PWAInstallButton';

interface SessionViewProps {
  roomState: RoomState;
  identity: {
    clientId: string;
    name: string;
    role: ClientRole;
    roomCode: string;
  };
  authUser: AuthUserSummary | null;
  isAuthorizedDirector: boolean;
  isRoomOwnerOrAdmin: boolean;
  syncStatus: SyncStatus;
  lastCachedAt: string;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  onToggleWakeLock: () => void;
  onUpdateProfile: (updates: Partial<{ name: string; role: ClientRole }>) => void;
  onRequestDirectorMode: () => void;
  onSignInDirector: () => Promise<{ ok: boolean; error?: string }>;
  onSignOutDirector: () => Promise<void>;
  onLockThisDevice: () => Promise<void>;
  onSwitchRoom: (code: string) => void;
  onRefreshOfflineCache: () => Promise<boolean>;
  onConfigurePin: (
    action: 'set' | 'clear',
    pin?: string,
    currentPin?: string
  ) => Promise<string | null>;
}

export const SessionView: React.FC<SessionViewProps> = ({
  roomState,
  identity,
  authUser,
  isAuthorizedDirector,
  isRoomOwnerOrAdmin,
  syncStatus,
  lastCachedAt,
  wakeLockSupported,
  wakeLockActive,
  onToggleWakeLock,
  onUpdateProfile,
  onRequestDirectorMode,
  onSignInDirector,
  onSignOutDirector,
  onLockThisDevice,
  onSwitchRoom,
  onRefreshOfflineCache,
  onConfigurePin,
}) => {
  const [roomInput, setRoomInput] = useState(identity.roomCode);
  const [nameInput, setNameInput] = useState(identity.name);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [syncingCache, setSyncingCache] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);

  const [newPin, setNewPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<string | null>(null);

  const canManagePin =
    Boolean(authUser) && (isAuthorizedDirector || isRoomOwnerOrAdmin || !roomState.hasDirectorPin);

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${encodeURIComponent(roomState.roomCode)}`
      : '';

  useEffect(() => {
    setRoomInput(identity.roomCode);
  }, [identity.roomCode]);

  useEffect(() => {
    setNameInput(identity.name);
  }, [identity.name]);

  useEffect(() => {
    if (!joinUrl) return;
    let active = true;
    QRCode.toDataURL(joinUrl, {
      width: 240,
      margin: 1,
      color: {
        dark: '#1C1917',
        light: '#FAF8F4',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // clipboard blocked
    }
  };

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomInput.trim()) return;
    onSwitchRoom(roomInput);
  };

  const handleNameBlur = () => {
    const clean = nameInput.trim();
    if (clean && clean !== identity.name) {
      onUpdateProfile({ name: clean });
    }
  };

  const handleCacheRefresh = async () => {
    setSyncingCache(true);
    setCacheMessage(null);
    const ok = await onRefreshOfflineCache();
    setSyncingCache(false);
    setCacheMessage(
      ok
        ? `Verified cloud & offline copy: ${roomState.songs.length} hymns and ${roomState.setlists.length} setlists saved on this device.`
        : 'Offline right now — your previously saved hymns and setlists remain ready to use.'
    );
  };

  const handlePinSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPin(true);
    setPinFeedback(null);
    const err = await onConfigurePin('set', newPin, currentPin || undefined);
    setSavingPin(false);
    if (err) {
      setPinFeedback(err);
    } else {
      setNewPin('');
      setCurrentPin('');
      setPinFeedback(
        'Persistent Director PIN saved to cloud database. Other devices must enter this PIN to become Director.'
      );
    }
  };

  const handlePinClear = async () => {
    setSavingPin(true);
    setPinFeedback(null);
    const err = await onConfigurePin('clear', undefined, currentPin || undefined);
    setSavingPin(false);
    if (err) {
      setPinFeedback(err);
    } else {
      setCurrentPin('');
      setPinFeedback('Director PIN removed for this room.');
    }
  };

  const formattedCacheTime = new Date(lastCachedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-8 py-6 md:py-10 pb-24">
      <div className="pb-6 border-b border-[#E4DDD1] dark:border-[#2C2825]">
        <p className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
          Sanctuary Sync &amp; Performance Stability
        </p>
        <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
          Live Session &amp; Offline Access
        </h1>
        <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#A8A095] max-w-2xl">
          Share the room code or QR with choir members and churchgoers so everyone follows the
          director&apos;s live lyrics in real time, backed by persistent cloud sync and full offline
          caching.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Left Column: Room Sharing & Join */}
        <section className="space-y-8">
          <div className="rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#F5F1E9] dark:bg-[#191714] p-6">
            <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center">
              <div className="shrink-0 rounded-xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4] p-3">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code to join room ${roomState.roomCode}`}
                    className="w-36 h-36 block"
                  />
                ) : (
                  <div className="w-36 h-36 flex items-center justify-center text-xs text-[#6B6359]">
                    Preparing QR...
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <p className="text-xs text-[#6B6359] dark:text-[#A39A8E]">Active Room Code</p>
                  <p className="mt-0.5 font-mono text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F5F1E8]">
                    {roomState.roomCode}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#B6AEA2]">
                  {syncStatus === 'connected' ? (
                    <Wifi className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                  ) : (
                    <WifiOff className="w-4 h-4 text-[#857D72]" />
                  )}
                  <span>
                    {syncStatus === 'connected'
                      ? 'Connected to live cloud sanctuary sync'
                      : syncStatus === 'reconnecting'
                        ? 'Syncing with cloud sanctuary...'
                        : 'Offline mode — cached lyrics active'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="min-h-[42px] px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Join Link Copied' : 'Copy Choir Join Link'}
                </button>
              </div>
            </div>

            <form
              onSubmit={handleRoomSubmit}
              className="mt-6 pt-5 border-t border-[#E4DDD1] dark:border-[#2C2825]"
            >
              <label
                htmlFor="room-code-input"
                className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-2"
              >
                Join or Create Another Sanctuary Room
              </label>
              <div className="flex gap-2">
                <input
                  id="room-code-input"
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                  placeholder="e.g. REHEARSAL-THU or VIGIL-6PM"
                  maxLength={24}
                  className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3.5 font-mono text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#23201C] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#EAE3D7] dark:hover:bg-[#2C2824] whitespace-nowrap cursor-pointer"
                >
                  Switch Room
                </button>
              </div>
            </form>
          </div>

          {/* Connected Choir & Congregation Presence */}
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[#E4DDD1] dark:border-[#2C2825]">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  Connected Devices
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#6B6359] dark:text-[#A39A8E]">
                {roomState.participants.length} online
              </span>
            </div>

            <ul className="mt-3 divide-y divide-[#EAE3D7] dark:divide-[#26221E]">
              {roomState.participants.map((p) => (
                <li
                  key={p.clientId}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <span className="font-medium text-[#1C1917] dark:text-[#F5F1E8] truncate">
                    {p.name}
                    {p.clientId === identity.clientId ? ' (This device)' : ''}
                  </span>
                  <span
                    className={`text-xs shrink-0 ${
                      p.role === 'director'
                        ? 'font-medium text-[#7F1D1D] dark:text-[#D4A259]'
                        : 'text-[#6B6359] dark:text-[#9C9387]'
                    }`}
                  >
                    {p.role === 'director' ? 'Choir Director' : 'Choir / Congregation'}
                  </span>
                </li>
              ))}
              {roomState.participants.length === 0 && (
                <li className="py-4 text-sm text-[#6B6359] dark:text-[#9C9387]">
                  Working offline — live presence resumes automatically when reconnected.
                </li>
              )}
            </ul>
          </div>
        </section>

        {/* Right Column: Role, Persistent Director PIN, & Offline Stability */}
        <section className="space-y-8">
          {/* Device Role & Name */}
          <div className="rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] p-6 space-y-5">
            <div>
              <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                This Device
              </h2>
              <p className="mt-1 text-xs text-[#6B6359] dark:text-[#A39A8E]">
                Choose whether this phone or tablet leads the liturgy or follows the choir director.
              </p>
            </div>

            <div>
              <label
                htmlFor="device-display-name"
                className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1.5"
              >
                Display Name
              </label>
              <input
                id="device-display-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={handleNameBlur}
                maxLength={40}
                placeholder="e.g. Soprano I, Organist, Maria"
                className="w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-2">
                Role in Sanctuary
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#F2EEE6] dark:bg-[#1B1917]">
                <button
                  type="button"
                  onClick={() => onUpdateProfile({ role: 'member' })}
                  className={`min-h-[42px] rounded-md text-sm font-medium transition-colors cursor-pointer ${
                    identity.role === 'member'
                      ? 'bg-[#FAF8F4] dark:bg-[#2A2622] text-[#1C1917] dark:text-[#F5F1E8] shadow-xs'
                      : 'text-[#6B6359] dark:text-[#A39A8E]'
                  }`}
                >
                  Choir / Congregation
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (identity.role !== 'director') {
                      onRequestDirectorMode();
                    }
                  }}
                  className={`min-h-[42px] rounded-md text-sm font-medium transition-colors cursor-pointer ${
                    identity.role === 'director'
                      ? 'bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110]'
                      : 'text-[#6B6359] dark:text-[#A39A8E]'
                  }`}
                >
                  Choir Director
                </button>
              </div>
            </div>

            {/* Director Account Bar */}
            <div className="pt-4 border-t border-[#E4DDD1] dark:border-[#2C2825] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <p className="font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  {authUser ? authUser.email : 'Not signed in (Choir / Congregation)'}
                </p>
                <p className="mt-0.5 text-[#6B6359] dark:text-[#A39A8E]">
                  {authUser
                    ? isAuthorizedDirector
                      ? 'Authorized Director for this room'
                      : 'Signed in — PIN required for Director Mode'
                    : 'Only choir directors need to sign in.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {authUser ? (
                  <>
                    {roomState.hasDirectorPin && isAuthorizedDirector && (
                      <button
                        type="button"
                        onClick={() => void onLockThisDevice()}
                        className="min-h-[38px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] whitespace-nowrap cursor-pointer"
                      >
                        Lock Device
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onSignOutDirector()}
                      className="min-h-[38px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#6B6359] dark:text-[#A39A8E] hover:text-[#1C1917] dark:hover:text-[#F5F1E8] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onSignInDirector()}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Director Sign-In
                  </button>
                )}
              </div>
            </div>

            {/* Persistent Director PIN Protection */}
            {canManagePin && (
              <div className="pt-4 border-t border-[#E4DDD1] dark:border-[#2C2825]">
                <div className="flex flex-wrap items-center gap-2">
                  <Lock className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                  <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F5F1E8]">
                    Persistent Director PIN
                  </h3>
                  <span className="text-xs text-[#6B6359] dark:text-[#A39A8E]">
                    ·{' '}
                    {roomState.hasDirectorPin
                      ? `Protected (v${roomState.pinVersion})`
                      : 'Not set'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#6B6359] dark:text-[#A39A8E]">
                  Stored persistently in the cloud database for room{' '}
                  <span className="font-mono">{roomState.roomCode}</span>. Stays locked across idle
                  periods, device switches, and after publishing. Rotating the PIN instantly signs
                  out prior devices.
                </p>

                <form onSubmit={handlePinSave} className="mt-3 space-y-2.5">
                  {roomState.hasDirectorPin && !isRoomOwnerOrAdmin && (
                    <input
                      type="password"
                      required
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value)}
                      placeholder="Current PIN"
                      className="w-full min-h-[40px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                    />
                  )}
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="password"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder={
                        roomState.hasDirectorPin ? 'New PIN (4–12 chars)' : 'Set 4–12 char PIN'
                      }
                      minLength={4}
                      maxLength={12}
                      required
                      className="min-w-0 flex-1 min-h-[40px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                    />
                    <button
                      type="submit"
                      disabled={savingPin}
                      className="min-h-[40px] px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-xs font-medium whitespace-nowrap disabled:opacity-50 cursor-pointer"
                    >
                      {savingPin ? 'Saving...' : roomState.hasDirectorPin ? 'Update PIN' : 'Save PIN'}
                    </button>
                    {roomState.hasDirectorPin && (
                      <button
                        type="button"
                        disabled={savingPin}
                        onClick={() => void handlePinClear()}
                        className="min-h-[40px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#7F1D1D] dark:text-[#F87171] whitespace-nowrap disabled:opacity-50 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </form>

                {pinFeedback && (
                  <p className="mt-2 text-xs text-[#7F1D1D] dark:text-[#D4A259]">{pinFeedback}</p>
                )}
              </div>
            )}
          </div>

          {/* Offline Performance Stability Card */}
          <div className="rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                  <h2 className="font-serif text-xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                    Offline Performance Cache
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#6B6359] dark:text-[#A39A8E]">
                  All hymns, stanzas, and Mass setlists are stored locally via Firestore offline
                  persistence and device storage so Mass never stalls if sanctuary Wi-Fi drops.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#44403C] dark:text-[#D6CFC5] pt-1">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                Ready offline
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{roomState.songs.length} hymns cached</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {roomState.setlists.length} setlists cached
              </span>
              <span aria-hidden="true">·</span>
              <span>Saved {formattedCacheTime}</span>
            </div>

            {cacheMessage && (
              <p className="text-xs text-[#57534E] dark:text-[#B6AEA2]">{cacheMessage}</p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void handleCacheRefresh()}
                disabled={syncingCache}
                className="min-h-[44px] px-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${syncingCache ? 'animate-spin' : ''}`} />
                Verify &amp; Refresh Cache
              </button>

              {wakeLockSupported && (
                <button
                  type="button"
                  onClick={onToggleWakeLock}
                  className={`min-h-[44px] px-4 rounded-lg border text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                    wakeLockActive
                      ? 'border-[#7F1D1D] bg-[#7F1D1D]/10 text-[#7F1D1D] dark:border-[#D4A259] dark:bg-[#D4A259]/15 dark:text-[#D4A259]'
                      : 'border-[#D8D0C2] dark:border-[#322D28] text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18]'
                  }`}
                >
                  <SunMedium className="w-4 h-4" />
                  {wakeLockActive ? 'Screen Awake On' : 'Keep Screen Awake'}
                </button>
              )}

              <PWAInstallButton />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

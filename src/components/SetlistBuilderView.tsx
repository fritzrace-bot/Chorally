import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Radio, Trash2 } from 'lucide-react';
import { LITURGICAL_PARTS } from '../data/massSongs';
import type { ClientRole, RoomState, Setlist, SetlistItem } from '../types';

interface SetlistBuilderViewProps {
  roomState: RoomState;
  role: ClientRole;
  onSetActiveSetlist: (setlistId: string, pushFirstSong?: boolean) => void;
  onSaveSetlist: (setlist: Setlist) => void;
  onDeleteSetlist: (setlistId: string) => void;
  onPushSongFromSetlist: (songId: string, setlistId: string) => void;
  onRequestDirectorMode: () => void;
}

export const SetlistBuilderView: React.FC<SetlistBuilderViewProps> = ({
  roomState,
  role,
  onSetActiveSetlist,
  onSaveSetlist,
  onDeleteSetlist,
  onPushSongFromSetlist,
  onRequestDirectorMode,
}) => {
  const [selectedId, setSelectedId] = useState<string>(roomState.activeSetlistId);
  const [addingSongId, setAddingSongId] = useState<string>(roomState.songs[0]?.id || '');
  const [addingPart, setAddingPart] = useState<string>('Communion I');
  const [addingNote, setAddingNote] = useState<string>('');
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const isDirector = role === 'director';

  const selectedSetlist = useMemo(() => {
    return (
      roomState.setlists.find((sl) => sl.id === selectedId) ||
      roomState.setlists.find((sl) => sl.id === roomState.activeSetlistId) ||
      roomState.setlists[0]
    );
  }, [roomState.setlists, selectedId, roomState.activeSetlistId]);

  const handleCreateSetlist = () => {
    const newId = `setlist-${Date.now()}`;
    const created: Setlist = {
      id: newId,
      name: 'New Mass Setlist',
      occasion: 'Sunday Liturgy',
      updatedAt: new Date().toISOString(),
      items: roomState.songs.slice(0, 4).map((song, idx) => ({
        id: `${newId}-item-${idx}`,
        songId: song.id,
        partLabel:
          idx === 0
            ? 'Entrance'
            : idx === 1
              ? 'Kyrie'
              : idx === 2
                ? 'Offertory'
                : 'Communion I',
      })),
    };
    onSaveSetlist(created);
    setSelectedId(newId);
  };

  const updateSelected = (updater: (current: Setlist) => Setlist) => {
    if (!selectedSetlist || !isDirector) return;
    onSaveSetlist({
      ...updater(selectedSetlist),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleMoveItem = (index: number, delta: number) => {
    if (!selectedSetlist) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= selectedSetlist.items.length) return;
    updateSelected((curr) => {
      const copy = [...curr.items];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return { ...curr, items: copy };
    });
  };

  const handleRemoveItem = (itemId: string) => {
    updateSelected((curr) => ({
      ...curr,
      items: curr.items.filter((i) => i.id !== itemId),
    }));
  };

  const handleUpdateItem = (itemId: string, patch: Partial<SetlistItem>) => {
    updateSelected((curr) => ({
      ...curr,
      items: curr.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    }));
  };

  const handleAddSong = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingSongId || !selectedSetlist) return;
    updateSelected((curr) => ({
      ...curr,
      items: [
        ...curr.items,
        {
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          songId: addingSongId,
          partLabel: addingPart || 'Hymn',
          notes: addingNote.trim() || undefined,
        },
      ],
    }));
    setAddingNote('');
  };

  const handlePushSetlist = () => {
    if (!selectedSetlist) return;
    onSetActiveSetlist(selectedSetlist.id, true);
    setPushFeedback(`Pushed "${selectedSetlist.name}" to all synced devices.`);
    window.setTimeout(() => setPushFeedback(null), 3500);
  };

  return (
    <div className="mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-8 py-6 md:py-10 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E4DDD1] dark:border-[#2C2825]">
        <div>
          <p className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
            Liturgical Program
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
            Mass Setlists
          </h1>
          <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#A8A095] max-w-2xl">
            Organize hymns in liturgical order and push the active lineup to every choir member and
            parishioner device simultaneously.
          </p>
        </div>

        {isDirector ? (
          <button
            type="button"
            onClick={handleCreateSetlist}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Setlist
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequestDirectorMode}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] whitespace-nowrap cursor-pointer"
          >
            Switch to Director to Edit
          </button>
        )}
      </div>

      {pushFeedback && (
        <div
          role="status"
          className="mt-5 flex items-center gap-2.5 rounded-xl border border-[#7F1D1D]/25 dark:border-[#D4A259]/30 bg-[#7F1D1D]/[0.06] dark:bg-[#D4A259]/[0.1] px-4 py-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
        >
          <Check className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259] shrink-0" />
          <span>{pushFeedback}</span>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-8 items-start">
        {/* Saved Setlists Column */}
        <div className="space-y-2 lg:pr-6 lg:border-r border-[#E4DDD1] dark:border-[#2C2825]">
          <h2 className="font-sans text-xs font-semibold text-[#6B6359] dark:text-[#A39A8E] mb-3">
            Saved Lineups ({roomState.setlists.length})
          </h2>
          {roomState.setlists.map((sl) => {
            const isActive = sl.id === roomState.activeSetlistId;
            const isSelected = sl.id === selectedSetlist?.id;
            return (
              <button
                key={sl.id}
                type="button"
                onClick={() => setSelectedId(sl.id)}
                className={`w-full text-left rounded-xl p-4 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#F2EEE6] dark:bg-[#1F1C18] border border-[#D8CFC0] dark:border-[#3A332C]'
                    : 'border border-transparent hover:bg-[#F5F1E9] dark:hover:bg-[#191714]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F1E8] truncate">
                    {sl.name}
                  </span>
                  {isActive && (
                    <span className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259] shrink-0">
                      Active
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-[#6B6359] dark:text-[#9C9387]">
                  <span className="truncate">{sl.occasion || 'Liturgical Setlist'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums shrink-0">{sl.items.length} hymns</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Setlist Detail / Editor */}
        {selectedSetlist && (
          <section className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E4DDD1] dark:border-[#2C2825]">
              <div className="min-w-0 flex-1 space-y-2">
                {isDirector ? (
                  <>
                    <input
                      type="text"
                      value={selectedSetlist.name}
                      onChange={(e) =>
                        updateSelected((curr) => ({ ...curr, name: e.target.value }))
                      }
                      aria-label="Setlist name"
                      className="w-full max-w-lg font-serif text-2xl sm:text-3xl font-medium bg-transparent border-b border-transparent hover:border-[#D8D0C2] focus:border-[#7F1D1D] dark:focus:border-[#D4A259] text-[#1C1917] dark:text-[#F5F1E8] focus:outline-none pb-1"
                    />
                    <input
                      type="text"
                      value={selectedSetlist.occasion}
                      onChange={(e) =>
                        updateSelected((curr) => ({ ...curr, occasion: e.target.value }))
                      }
                      placeholder="Occasion or Mass schedule (e.g. Sunday 10:00 AM)"
                      aria-label="Setlist occasion"
                      className="w-full max-w-lg text-sm bg-transparent border-b border-transparent hover:border-[#D8D0C2] focus:border-[#7F1D1D] dark:focus:border-[#D4A259] text-[#6B6359] dark:text-[#A39A8E] focus:outline-none pb-1"
                    />
                  </>
                ) : (
                  <>
                    <h2 className="font-serif text-2xl sm:text-3xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                      {selectedSetlist.name}
                    </h2>
                    <p className="text-sm text-[#6B6359] dark:text-[#A39A8E]">
                      {selectedSetlist.occasion}
                    </p>
                  </>
                )}
              </div>

              {isDirector && (
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePushSetlist}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#691616] dark:hover:bg-[#E1B26D] whitespace-nowrap cursor-pointer"
                  >
                    <Radio className="w-4 h-4" />
                    Push Setlist Live
                  </button>
                  {roomState.setlists.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteSetlist(selectedSetlist.id)}
                      aria-label="Delete setlist"
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-[#6B6359] hover:text-[#7F1D1D] dark:hover:text-[#F87171] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Ordered Hymns Table/List */}
            <ol className="mt-4 divide-y divide-[#EAE3D7] dark:divide-[#26221E]">
              {selectedSetlist.items.map((item, idx) => {
                const song = roomState.songs.find((s) => s.id === item.songId);
                if (!song) return null;
                const isLiveNow =
                  roomState.activeSetlistId === selectedSetlist.id &&
                  roomState.liveSongId === song.id;

                return (
                  <li
                    key={item.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <span className="font-mono text-xs tabular-nums text-[#857D72] dark:text-[#78716C] pt-1 w-6 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <span className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                            {song.title}
                          </span>
                          {isLiveNow && (
                            <span className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
                              Now Live
                            </span>
                          )}
                        </div>

                        {isDirector ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <select
                              value={item.partLabel}
                              onChange={(e) =>
                                handleUpdateItem(item.id, { partLabel: e.target.value })
                              }
                              aria-label="Liturgical part"
                              className="min-h-[36px] rounded-md border border-[#DDD5C7] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-2.5 text-xs text-[#44403C] dark:text-[#D6CFC5]"
                            >
                              {LITURGICAL_PARTS.map((part) => (
                                <option key={part} value={part}>
                                  {part}
                                </option>
                              ))}
                              {!LITURGICAL_PARTS.includes(item.partLabel) && (
                                <option value={item.partLabel}>{item.partLabel}</option>
                              )}
                            </select>
                            <input
                              type="text"
                              value={item.notes || ''}
                              onChange={(e) =>
                                handleUpdateItem(item.id, { notes: e.target.value })
                              }
                              placeholder="Choir note (e.g. Descant, A cappella)..."
                              aria-label="Choir performance note"
                              className="min-h-[36px] flex-1 min-w-[180px] rounded-md border border-[#DDD5C7] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-2.5 text-xs text-[#44403C] dark:text-[#D6CFC5] placeholder:text-[#9C9387]"
                            />
                          </div>
                        ) : (
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B6359] dark:text-[#9C9387]">
                            <span>{item.partLabel}</span>
                            {song.keySignature && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{song.keySignature}</span>
                              </>
                            )}
                            {item.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="italic">{item.notes}</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pl-9 sm:pl-0 shrink-0">
                      {isDirector && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPushSongFromSetlist(song.id, selectedSetlist.id)}
                            className="min-h-[38px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] whitespace-nowrap cursor-pointer"
                          >
                            Push Now
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveItem(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move hymn up"
                            className="min-h-[38px] min-w-[38px] rounded-lg border border-transparent hover:border-[#D8D0C2] dark:hover:border-[#322D28] text-[#6B6359] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveItem(idx, 1)}
                            disabled={idx === selectedSetlist.items.length - 1}
                            aria-label="Move hymn down"
                            className="min-h-[38px] min-w-[38px] rounded-lg border border-transparent hover:border-[#D8D0C2] dark:hover:border-[#322D28] text-[#6B6359] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            aria-label="Remove hymn from setlist"
                            className="min-h-[38px] min-w-[38px] rounded-lg text-[#78716C] hover:text-[#7F1D1D] dark:hover:text-[#F87171] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}

              {selectedSetlist.items.length === 0 && (
                <li className="py-10 text-center text-sm text-[#6B6359] dark:text-[#9C9387]">
                  This setlist has no hymns yet. Add hymns from the songbook below.
                </li>
              )}
            </ol>

            {/* Add Hymn to Setlist Bar (Directors) */}
            {isDirector && (
              <form
                onSubmit={handleAddSong}
                className="mt-6 rounded-xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#F5F1E9] dark:bg-[#191714] p-4"
              >
                <p className="text-xs font-semibold text-[#57534E] dark:text-[#A8A095] mb-3">
                  Add Hymn to {selectedSetlist.name}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_0.9fr_1fr_auto] gap-2.5">
                  <select
                    value={addingSongId}
                    onChange={(e) => setAddingSongId(e.target.value)}
                    aria-label="Choose hymn to add"
                    className="min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                  >
                    {roomState.songs.map((song) => (
                      <option key={song.id} value={song.id}>
                        {song.title}
                      </option>
                    ))}
                  </select>

                  <select
                    value={addingPart}
                    onChange={(e) => setAddingPart(e.target.value)}
                    aria-label="Liturgical part for added hymn"
                    className="min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                  >
                    {LITURGICAL_PARTS.map((part) => (
                      <option key={part} value={part}>
                        {part}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={addingNote}
                    onChange={(e) => setAddingNote(e.target.value)}
                    placeholder="Optional cue note"
                    className="min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8] placeholder:text-[#9C9387]"
                  />

                  <button
                    type="submit"
                    className="min-h-[42px] px-4 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

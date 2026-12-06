import React, { useMemo, useState } from 'react';
import { BookOpen, Edit3, FileText, Plus, Radio, Search, Trash2, X } from 'lucide-react';
import type { ClientRole, LiturgicalCategory, RoomState, Song, Stanza } from '../types';

const CATEGORIES: Array<'All' | LiturgicalCategory> = [
  'All',
  'Entrance',
  'Mass Parts',
  'Offertory',
  'Communion',
  'Recessional',
];

const SOURCE_PDF_URL = '/assets/aistudio/ENGLISH-MASS-SONGS_ea3fced2.pdf';

function stanzasToRawText(stanzas: Stanza[]): string {
  return stanzas
    .map((st) => {
      const header = st.label ? `[${st.label}]\n` : '';
      return `${header}${st.lines.join('\n')}`;
    })
    .join('\n\n');
}

function rawTextToStanzas(songId: string, raw: string): Stanza[] {
  const blocks = raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let label: string | undefined;
    if (lines[0]?.startsWith('[') && lines[0]?.endsWith(']')) {
      label = lines[0].slice(1, -1).trim();
      lines.shift();
    }
    const lowerLabel = (label || '').toLowerCase();
    return {
      id: `${songId}-st-${idx + 1}`,
      label,
      isRefrain: lowerLabel.includes('refrain') || lowerLabel.includes('chorus'),
      isDescant: lowerLabel.includes('descant'),
      lines: lines.length > 0 ? lines : ['(Instrumental)'],
    };
  });
}

interface HymnalViewProps {
  roomState: RoomState;
  role: ClientRole;
  onPushLiveSong: (songId: string) => void;
  onAddSongToActiveSetlist: (song: Song) => void;
  onSaveSong: (song: Song) => void;
  onDeleteSong: (songId: string) => void;
}

export const HymnalView: React.FC<HymnalViewProps> = ({
  roomState,
  role,
  onPushLiveSong,
  onAddSongToActiveSetlist,
  onSaveSong,
  onDeleteSong,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | LiturgicalCategory>('All');
  const [selectedSongId, setSelectedSongId] = useState<string>(roomState.songs[0]?.id || '');
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [editingSong, setEditingSong] = useState<{
    id: string;
    isNew: boolean;
    title: string;
    category: LiturgicalCategory;
    keySignature: string;
    tempoNote: string;
    rawLyrics: string;
  } | null>(null);
  const [addedToast, setAddedToast] = useState<string | null>(null);

  const isDirector = role === 'director';

  const filteredSongs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roomState.songs.filter((song) => {
      if (category !== 'All' && song.category !== category) return false;
      if (!q) return true;
      if (song.title.toLowerCase().includes(q)) return true;
      return song.stanzas.some((st) => st.lines.some((line) => line.toLowerCase().includes(q)));
    });
  }, [roomState.songs, category, search]);

  const selectedSong = useMemo(() => {
    return (
      filteredSongs.find((s) => s.id === selectedSongId) ||
      roomState.songs.find((s) => s.id === selectedSongId) ||
      filteredSongs[0] ||
      roomState.songs[0]
    );
  }, [filteredSongs, roomState.songs, selectedSongId]);

  const openEditor = (song?: Song) => {
    if (song) {
      setEditingSong({
        id: song.id,
        isNew: false,
        title: song.title,
        category: song.category,
        keySignature: song.keySignature || '',
        tempoNote: song.tempoNote || '',
        rawLyrics: stanzasToRawText(song.stanzas),
      });
    } else {
      setEditingSong({
        id: `hymn-${Date.now()}`,
        isNew: true,
        title: '',
        category: 'Communion',
        keySignature: '',
        tempoNote: '',
        rawLyrics: '[Refrain]\nEnter refrain lines here\n\n[Verse 1]\nEnter verse lines here',
      });
    }
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSong || !editingSong.title.trim()) return;
    const stanzas = rawTextToStanzas(editingSong.id, editingSong.rawLyrics);
    if (stanzas.length === 0) return;

    const existing = roomState.songs.find((s) => s.id === editingSong.id);
    const saved: Song = {
      id: editingSong.id,
      title: editingSong.title.trim(),
      category: editingSong.category,
      pdfPage: existing?.pdfPage,
      keySignature: editingSong.keySignature.trim() || undefined,
      tempoNote: editingSong.tempoNote.trim() || undefined,
      stanzas,
    };

    onSaveSong(saved);
    setSelectedSongId(saved.id);
    setEditingSong(null);
  };

  const handleAddToSetlist = (song: Song) => {
    onAddSongToActiveSetlist(song);
    setAddedToast(`Added "${song.title}" to the active setlist.`);
    window.setTimeout(() => setAddedToast(null), 2800);
  };

  return (
    <div className="mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-8 py-6 md:py-10 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E4DDD1] dark:border-[#2C2825]">
        <div>
          <p className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259]">
            English Mass Songbook
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
            Hymnal Archive
          </h1>
          <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#A8A095]">
            {roomState.songs.length} Mass hymns indexed and stored locally for offline sanctuary
            access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowPdfModal(true)}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Original PDF Booklet
          </button>
          {isDirector && (
            <button
              type="button"
              onClick={() => openEditor()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1C1917] dark:bg-[#F5F1E8] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Hymn
            </button>
          )}
        </div>
      </div>

      {/* Search & Category Filter Bar */}
      <div className="mt-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#857D72] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search hymn title or lyrics..."
            aria-label="Search hymn title or lyrics"
            className="w-full min-h-[44px] pl-10 pr-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] text-sm text-[#1C1917] dark:text-[#F5F1E8] placeholder:text-[#8E867B] focus:outline-none focus:ring-2 focus:ring-[#7F1D1D]/35 dark:focus:ring-[#D4A259]/35"
          />
        </div>

        <div
          className="flex items-center gap-1 overflow-x-auto p-1 rounded-lg bg-[#F2EEE6] dark:bg-[#1B1917]"
          role="tablist"
          aria-label="Filter hymns by liturgical category"
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#FAF8F4] dark:bg-[#2A2622] text-[#1C1917] dark:text-[#F5F1E8] shadow-xs'
                    : 'text-[#6B6359] dark:text-[#A39A8E] hover:text-[#1C1917] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {addedToast && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-[#7F1D1D]/25 dark:border-[#D4A259]/30 bg-[#7F1D1D]/[0.06] dark:bg-[#D4A259]/[0.1] px-4 py-2.5 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
        >
          {addedToast}
        </div>
      )}

      {/* Two-Column Hymnal Index + Full Lyric Preview */}
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-8 items-start">
        <div className="divide-y divide-[#EAE3D7] dark:divide-[#26221E] lg:pr-6 lg:border-r border-[#E4DDD1] dark:border-[#2C2825]">
          {filteredSongs.map((song, idx) => {
            const selected = song.id === selectedSong?.id;
            const isLive = song.id === roomState.liveSongId;
            return (
              <button
                key={song.id}
                type="button"
                onClick={() => setSelectedSongId(song.id)}
                className={`w-full text-left py-3.5 px-3 rounded-lg transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#F2EEE6] dark:bg-[#1F1C18]'
                    : 'hover:bg-[#F5F1E9] dark:hover:bg-[#191714]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <span className="font-mono text-xs tabular-nums text-[#857D72] dark:text-[#78716C] shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F1E8] truncate">
                      {song.title}
                    </span>
                  </div>
                  {isLive && (
                    <span className="text-xs font-medium text-[#7F1D1D] dark:text-[#D4A259] shrink-0">
                      Live
                    </span>
                  )}
                </div>
                <div className="mt-1 pl-6 flex items-center gap-2 text-xs text-[#6B6359] dark:text-[#9C9387]">
                  <span>{song.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{song.stanzas.length} stanzas</span>
                  {song.pdfPage && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">p. {song.pdfPage}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}

          {filteredSongs.length === 0 && (
            <div className="py-12 text-center text-sm text-[#6B6359] dark:text-[#9C9387]">
              No hymns match &ldquo;{search}&rdquo;.
            </div>
          )}
        </div>

        {/* Selected Hymn Full Sheet */}
        {selectedSong && (
          <article className="min-w-0 max-w-2xl">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E4DDD1] dark:border-[#2C2825]">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B6359] dark:text-[#A39A8E]">
                  <span className="font-medium text-[#7F1D1D] dark:text-[#D4A259]">
                    {selectedSong.category}
                  </span>
                  {selectedSong.keySignature && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Key of {selectedSong.keySignature}</span>
                    </>
                  )}
                  {selectedSong.tempoNote && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{selectedSong.tempoNote}</span>
                    </>
                  )}
                  {selectedSong.pdfPage && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Booklet p. {selectedSong.pdfPage}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="mt-1.5 font-serif text-3xl font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  {selectedSong.title}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isDirector && (
                  <>
                    <button
                      type="button"
                      onClick={() => onPushLiveSong(selectedSong.id)}
                      className="min-h-[42px] px-4 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#691616] dark:hover:bg-[#E1B26D] whitespace-nowrap cursor-pointer"
                    >
                      <Radio className="w-4 h-4" />
                      Push Live
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddToSetlist(selectedSong)}
                      className="min-h-[42px] px-3.5 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] whitespace-nowrap cursor-pointer"
                    >
                      Add to Setlist
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(selectedSong)}
                      aria-label="Edit hymn"
                      className="min-h-[42px] min-w-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-[#57534E] dark:text-[#B6AEA2] hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18] flex items-center justify-center cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {roomState.songs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSong(selectedSong.id)}
                        aria-label="Delete hymn"
                        className="min-h-[42px] min-w-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-[#78716C] hover:text-[#7F1D1D] dark:hover:text-[#F87171] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="mt-6 space-y-6">
              {selectedSong.stanzas.map((stanza, index) => (
                <div key={stanza.id} className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-[#78716C] dark:text-[#8E867B]">
                    <span className="font-mono tabular-nums">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    {stanza.label && (
                      <span
                        className={
                          stanza.isDescant
                            ? 'font-medium text-[#7F1D1D] dark:text-[#D4A259]'
                            : 'font-medium'
                        }
                      >
                        {stanza.label}
                      </span>
                    )}
                  </div>
                  <div
                    className={`font-hymn text-xl leading-[1.7] text-[#1C1917] dark:text-[#F5F1E8] ${
                      stanza.isRefrain ? 'font-medium' : ''
                    } ${stanza.isDescant ? 'italic' : ''}`}
                  >
                    {stanza.lines.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </article>
        )}
      </div>

      {/* Add / Edit Hymn Modal */}
      {editingSong && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hymn-editor-title"
        >
          <form
            onSubmit={handleSaveEditor}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4] dark:bg-[#181614] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <h2
                id="hymn-editor-title"
                className="font-serif text-2xl font-medium text-[#1C1917] dark:text-[#F5F1E8]"
              >
                {editingSong.isNew ? 'Add New Hymn' : 'Edit Hymn'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingSong(null)}
                aria-label="Close hymn editor"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#6B6359] hover:text-[#1C1917] dark:hover:text-[#F5F1E8]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1">
                Hymn Title
              </label>
              <input
                type="text"
                required
                value={editingSong.title}
                onChange={(e) => setEditingSong({ ...editingSong, title: e.target.value })}
                placeholder="e.g. Here I Am, Lord"
                className="w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1">
                  Category
                </label>
                <select
                  value={editingSong.category}
                  onChange={(e) =>
                    setEditingSong({
                      ...editingSong,
                      category: e.target.value as LiturgicalCategory,
                    })
                  }
                  className="w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                >
                  {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1">
                  Key Signature
                </label>
                <input
                  type="text"
                  value={editingSong.keySignature}
                  onChange={(e) =>
                    setEditingSong({ ...editingSong, keySignature: e.target.value })
                  }
                  placeholder="G Major"
                  className="w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1">
                  Tempo / Mood
                </label>
                <input
                  type="text"
                  value={editingSong.tempoNote}
                  onChange={(e) => setEditingSong({ ...editingSong, tempoNote: e.target.value })}
                  placeholder="Gentle, Flowing"
                  className="w-full min-h-[42px] rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] px-3 text-sm text-[#1C1917] dark:text-[#F5F1E8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#A8A095] mb-1">
                Lyrics (separate stanzas with a blank line; optional [Refrain], [Verse 1], [Descant])
              </label>
              <textarea
                rows={12}
                required
                value={editingSong.rawLyrics}
                onChange={(e) => setEditingSong({ ...editingSong, rawLyrics: e.target.value })}
                className="w-full rounded-lg border border-[#D8D0C2] dark:border-[#322D28] bg-[#FAF8F4] dark:bg-[#1B1917] p-3 font-serif text-base leading-relaxed text-[#1C1917] dark:text-[#F5F1E8]"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingSong(null)}
                className="min-h-[44px] px-4 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-sm font-medium text-[#1C1917] dark:text-[#F5F1E8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium cursor-pointer"
              >
                Save Hymn
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Original Mass PDF Reference Modal */}
      {showPdfModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-viewer-title"
        >
          <div className="w-full max-w-4xl h-[85vh] flex flex-col rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#FAF8F4] dark:bg-[#181614] overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#E4DDD1] dark:border-[#2C2825]">
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-4 h-4 text-[#7F1D1D] dark:text-[#D4A259]" />
                <h2
                  id="pdf-viewer-title"
                  className="font-serif text-lg font-medium text-[#1C1917] dark:text-[#F5F1E8]"
                >
                  English Mass Songs — Original Booklet PDF
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={SOURCE_PDF_URL}
                  download="ENGLISH-MASS-SONGS.pdf"
                  className="min-h-[38px] px-3 rounded-lg border border-[#D8D0C2] dark:border-[#322D28] text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8] inline-flex items-center hover:bg-[#F2EEE6] dark:hover:bg-[#1E1B18]"
                >
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  aria-label="Close PDF viewer"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#6B6359] hover:text-[#1C1917] dark:hover:text-[#F5F1E8]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <iframe
              src={SOURCE_PDF_URL}
              title="English Mass Songs PDF"
              className="flex-1 w-full bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};

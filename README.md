# Chorally

**Real-time synced choir and congregation Mass lyrics platform with director setlist push and offline-first performance stability.**

Chorally enables choir directors to organize liturgical setlists, push songs and stanzas live across every connected phone or tablet, and broadcast real-time performance cues during rehearsals or Mass — while caching all hymns and setlists locally so worship never stalls if sanctuary Wi-Fi drops.

---

## Features

- **Real-Time Live Sync (WebSockets)** — Choir directors push the active hymn, step through stanzas (`↑` / `↓`), switch hymns (`[` / `]`), and send live conductor cues (e.g., *Repeat Refrain*, *Descant — Sopranos*, *A Cappella*) to all connected choir and congregation devices simultaneously.
- **Offline-First Performance Stability (PWA)** — Installable Progressive Web App with Workbox service worker precaching and local storage synchronization. Every hymn and setlist remains readable and navigable even with zero network connectivity.
- **Liturgical Setlist Builder** — Create, edit, and reorder Mass setlists by liturgical part (*Entrance, Kyrie, Offertory, Great Amen, Lord's Prayer, Lamb of God, Communion, Recessional*) with per-song choir performance notes.
- **Preloaded English Mass Hymnal** — Ships with 14 English Mass songs plus full-text lyric search, category filtering, a built-in hymn editor, and an embedded viewer for the original Mass booklet PDF.
- **Zero-Friction Room Joining & Director PIN** — Shareable room links (`?room=SUNDAY-MASS`) and locally generated QR codes let choir members and parishioners join in seconds. Optional Director PIN protection prevents accidental song pushes during Mass.
- **Sanctuary Reading Ergonomics** — Adjustable lyric scale (`A-` / `A+`), Screen Wake Lock to prevent devices from dimming mid-hymn, Stage Focus fullscreen view, and Light (*Missal Alabaster*) / Dark (*Sanctuary Candlelight*) themes.

---

## Included English Mass Repertoire

| Liturgical Category | Hymns |
| --- | --- |
| **Entrance** | Glory and Praise to Our God |
| **Mass Parts** | Lord, Have Mercy · Great Amen · Our Father · Lamb of God |
| **Offertory** | I Offer My Life · Take and Receive |
| **Communion** | One More Gift · Anima Christi · In Him Alone · How Lovely is Your Dwelling Place · The Power of Your Love · Still |
| **Recessional** | I Will Sing Forever |

Three ready-to-use setlists are preconfigured out of the box: **Sunday Solemn Mass**, **Evening Thanksgiving Mass**, and **Choir Rehearsal — Communion Focus**.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Real-Time Backend:** Express + WebSockets (`ws`) with persistent room state (`data/rooms.json`)
- **Offline & PWA:** `vite-plugin-pwa` (Workbox), Web App Manifest, Screen Wake Lock API, local cache hydration
- **QR Sharing:** `qrcode` (client-side generation, no external API dependency)

---

## Getting Started

### Prerequisites

- Node.js 22+
- npm

### Installation & Local Development

```bash
# Install dependencies
npm install

# Start the Express + WebSocket + Vite dev server on port 3000
npm run dev
```

Open `http://localhost:3000` in two browser windows or across devices on the same network:
1. Keep one window as **Choir / Congregation** (default).
2. Click **Director Mode** in the second window to push hymns, advance stanzas, or send live conductor cues and watch the first window sync instantly.

### Production Build & Run

```bash
# Type-check
npm run lint

# Build the client bundle and PWA service worker
npm run build

# Run the production server
NODE_ENV=production npm start
```

---

## Project Structure

```text
├── server.ts                  # Express HTTP + WebSocket room sync server
├── vite.config.ts             # Vite + VitePWA Workbox configuration
├── index.html                 # HTML entry, fonts, and iOS/PWA meta tags
├── public/
│   ├── icon.svg               # Vector app icon
│   ├── pwa-*.png              # 192px, 512px, maskable, and Apple Touch icons
│   └── assets/aistudio/       # Original English Mass Songs PDF booklet
└── src/
    ├── App.tsx                # Top-level navigation, theme, and Director PIN modal
    ├── types.ts               # Shared domain & WebSocket event types
    ├── data/massSongs.ts      # 14 English Mass hymns and 3 default setlists
    ├── hooks/
    │   ├── useChoirSync.ts    # WebSocket client, auto-reconnect, offline cache
    │   └── usePWAInstall.ts   # PWA install prompt, online status, Wake Lock
    └── components/
        ├── LiveStageView.tsx      # Synced lyrics view & director live console
        ├── SetlistBuilderView.tsx # Mass setlist organizer & live push
        ├── HymnalView.tsx         # Searchable songbook, editor & PDF viewer
        ├── SessionView.tsx        # Room QR code, presence, PIN & offline cache
        └── PWAInstallButton.tsx   # Cross-platform install prompt (Chromium & iOS)
```

---

## Director Keyboard Shortcuts

When **Director Mode** is active on the **Live Hymn** tab:

- `↓` / `PageDown` — Push next stanza
- `↑` / `PageUp` — Push previous stanza
- `]` — Push next hymn in active setlist
- `[` — Push previous hymn in active setlist

---

## License

MIT

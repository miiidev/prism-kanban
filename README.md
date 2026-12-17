# Prism Kanban

> **Local-first, AI-powered hierarchical Kanban + Lapang deterministic scheduler & Malaysian university timetable planner.**
> Runs natively on Windows (Tauri v2 + SQLite) and on your phone as an offline-capable Progressive Web App (IndexedDB + Service Worker), with optional Firebase Auth + Cloud Firestore cross-device sync.

---

## Core Features

### 1. Hierarchical Kanban & Course Roll-Up (`Boards`)
- **Course → Topic → Assignment** nested folder hierarchy with slide-over **Folder Drawer** (`B` shortcut) and completion progress bars.
- **Assignment Kanban Boards** (`@dnd-kit` drag-and-drop across columns, inline editing, priority cycling, estimated study minutes, and `F11` borderless fullscreen for secondary/Spacedesk tablet displays).
- **Roll-Up Board** on any Course or Topic folder to aggregate all descendant tasks with origin breadcrumb tags.

### 2. Multimodal BYOK AI Brief & Lecture Audio Extractor (`Import Brief`)
- **Bring Your Own Key (BYOK):** Supports **Google Gemini**, **OpenAI**, **Anthropic**, and **Custom / Ollama** endpoints. Zero developer API keys are bundled — keys stay strictly on your device (Windows Credential Manager via `keyring` on desktop; device-only `localStorage` on mobile PWA) and are **never** synced to Firestore or JSON backups.
- **Input Modalities:** Native Windows clipboard screenshot capture (`Ctrl + V`), PNG/JPG/WebP/PDF drag-and-drop, raw text paste, and **Lecture Audio Extraction** (`MP3`, `M4A`, `WAV`, `OGG`, `AAC`, `FLAC`, `WebM`) with timestamp badges (`48:30`), verbatim source quotes, and multi-assignment drafts from a single lecture.

### 3. Integrated Lapang Scheduler, Timetable & Ambient Focus (`Schedule` & `Timetable`)
- **Today's Lapang (`Now`):** Proportional vertical hourly timeline (`Timeline | List`), live Mint `now` needle, Up Next hero card, Lemon **`I have time`** quick-win picker (`15m–90m`), missed-session check-in, dashed *lapang* free gaps (`+ Pull`), 1-click **Reshuffle**, RFC 5545 **`.ics` export**, and **WhatsApp progress summary** copy.
- **Week Plan (`Week`):** 7-day selector strip with due-date dots, **`3D | 7D`** proportional hourly timegrid, and drag-to-move in **Edit** mode.
- **Weekly Timetable (`Timetable`):** Lapang's ProReg-style **`WeeklyClassGrid`** (`Grid | List` toggle, 2D drag in **Edit** mode, 8-color swatch picker, dashed `Xh lapang` gaps), **2-Tier Importer** (`.ics` file, EN/BM university portal HTML/text paste, or BYOK screenshot vision), and **Study Boundaries** with Malaysian public holidays (2025–2027).
- **Ambient Focus Mode:** Full-viewport countdown ring, Screen Wake Lock, Web Audio completion chime, `+15 min`, anchored lecture audio quote & notes, and 1-click `Complete` (marks task Done + reshuffles).

### 4. Mobile Offline PWA & Firebase Cross-Device Sync
- **Schedule-first Mobile Shell (`< 768px`):** Flat **Fresh Mint Light Mode** default with a 5-slot bottom bar (`Today | Timetable | + | Boards | Sync`).
- **Offline-First:** Service Worker app-shell cache (`public/sw.js`), PWA `share_target` (`public/manifest.webmanifest`), and an **Offline Brief Queue** that stores briefs added offline in IndexedDB and extracts them when back online.
- **Optional Firebase Sync:** Owner-scoped Cloud Firestore (`users/{uid}/prism/workspace` guarded by `firestore.rules`) + JSON workspace backup & **Import Lapang Backup (`.json`)**.

---

## Quick Start

### Prerequisites
- **Node.js** `20+` and **npm**
- **Rust** (`rustup`) + **MSVC Build Tools** (only needed for the Windows Tauri desktop app)

### 1. Install Dependencies
```powershell
npm install
```

### 2. Run Desktop App (Tauri v2 + SQLite)
```powershell
npm run tauri dev
```

### 3. Run Mobile PWA / Web Mode (IndexedDB)
```powershell
npm run dev -- --host
```
Open `http://localhost:1420` (or your PC's local IP on your phone).

### 4. Optional: Enable Firebase Cross-Device Sync
1. Copy `.env.example` to `.env` and fill in your `VITE_FIREBASE_*` web app credentials from the Firebase Console.
2. Enable **Email/Password** (and optionally **Google**) under **Authentication → Sign-in method**.
3. Publish [`firestore.rules`](firestore.rules) under **Firestore Database → Rules**.

---

## Scripts & Verification

```powershell
npx tsc --noEmit                           # TypeScript check
npm run test                               # Vitest unit tests (Lapang engine & Prism bridge)
npm run build                              # Production Vite + PWA bundle (dist/)
cargo test --manifest-path src-tauri/Cargo.toml   # Rust SQLite & migration tests
cargo check --manifest-path src-tauri/Cargo.toml  # Full Tauri v2 backend check
```

---

## Documentation & Design
- **Product & Architecture Spec:** [`brief.md`](brief.md)
- **Figma Design System & Screens:** [Prism Kanban on Figma](https://www.figma.com/design/hzz9sOLbt72PjqunSZEmAG/prism-kanban)

# Project Brief: Prism Kanban (Tauri v2 Native Desktop App)
**Local-First, AI-Powered Hierarchical Kanban Workspace for Dual-Screen Desk Tablet Setups**

---

## 1. Executive Summary
**Prism Kanban** is a native Windows desktop application built with **Tauri v2** (a **Rust** backend paired with a **React + TypeScript** frontend rendered via Windows WebView2). It is designed to run on a Windows PC and display full-screen on an extended second monitor—specifically a repurposed Android 7 tablet connected via **Spacedesk**.

By compiling to a lightweight native Windows binary (~30–50 MB idle RAM) instead of running a separate browser server, Prism Kanban eliminates Android 7 WebView bottlenecks and browser clipboard permission prompts. The user slides their PC mouse cursor across screen edges onto the tablet display to manage coursework across a nested folder hierarchy (**Courses → Topics → Assignments**) and uses a native Rust multimodal AI pipeline to turn assignment screenshots, PDFs, lecture audio recordings, or pasted rubrics into structured Kanban tasks.

---

## 2. Target Hardware & UX Constraints
* **Host Machine:** Windows 10/11 PC running the compiled Tauri v2 native executable (`prism-kanban.exe`).
* **Secondary Display:** Generic Android 7 tablet connected via **Spacedesk** in Windows *Extend* mode. The app window is dragged onto the tablet display and toggled into borderless fullscreen (`F11` via Tauri's `Window` API).
* **Primary Input:** PC mouse sliding over from the primary monitor. Card drag-and-drop (`@dnd-kit`) must feel immediate, fluid, and desktop-snappy.
* **Screen Real Estate:** Compact tablet screens lose usable column space if a sidebar stays permanently open. Navigation relies on a slim top **Breadcrumb Bar** paired with an auto-collapsing **Slide-Over Folder Drawer** so Kanban columns retain full horizontal width.
* **Readability:** High-contrast dark theme (default) with optional light mode, crisp typography, and uncluttered card surfaces.

---

## 3. Core Functional Requirements

### 3.1 Hierarchical Folder Organization (`Courses → Topics → Assignments`)
* **Self-Referencing Tree Structure:** Supports nested levels (`Course` → `Topic` → `Assignment`), with full CRUD support (create, rename, reorder, move between parents, and delete).
* **Compact Breadcrumb Bar:** Always-visible top bar displaying the active path (e.g., `All Courses › Data Structures › Trees › Lab 2: Binary Search Trees`). Clicking any ancestor jumps directly to that level.
* **Slide-Over Folder Drawer:** Triggered by a top-left **Folders** button or keyboard shortcut (`B`). Displays an expandable tree of Courses, Topics, and Assignments, and automatically collapses once a destination is selected.
* **Context-Sensitive Views:**
  * **Root (`All Courses`):** Displays high-level Course cards with active assignment counts and overall completion progress bars, plus an **Upcoming Deadlines** strip.
  * **Course or Topic Level:** Displays child folder cards (Topics or Assignments) with task completion ratios (e.g., `5/8 done`), alongside a **"Roll-Up Board"** toggle that aggregates all tasks from nested assignments into one combined Kanban board.
  * **Assignment Level:** Opens that assignment's dedicated Kanban board (`To Do`, `Doing`, `Done`, plus custom columns) and a collapsible summary banner showing the assignment's due date and brief overview.

### 3.2 Kanban Board & Mouse Drag-and-Drop
* **Columns:** Default columns (`To Do`, `Doing`, `Done`) with support for adding, renaming, reordering, and deleting columns per assignment board.
* **Smooth Drag-and-Drop:** Instant mouse-driven card dragging within and across columns, persisting exact card ordering (`sort_order`) via Tauri IPC commands.
* **Task Card Metadata:**
  * `title` (concise actionable step)
  * `status` (column name)
  * `priority` (`Low`, `Medium`, `High`)
  * `due_date` (optional ISO date)
  * `notes` (rubric constraints, file names, or details)
* **Quick Card Actions:** Inline title editing, one-click completion toggle, priority badge cycling, and a detail drawer/modal for editing notes.

### 3.3 Native Multimodal AI Assignment Brief Extractor
Replaces manual task entry by parsing visual, text-based, or spoken assignment briefs into structured folders and actionable cards:
* **Three Seamless Input Methods:**
  1. **Native Global Clipboard Capture (`Ctrl + V`):** Snip an assignment page on the primary PC monitor (`Win + Shift + S`), slide the cursor onto the tablet screen, and press `Ctrl + V` anywhere in the app. Rust's `arboard` crate reads raw RGBA screenshot bytes directly from the Windows clipboard without browser permission dialogs.
  2. **File Drag-and-Drop / Picker:** Drop images (`PNG`, `JPG`, `WebP`), documents (`PDF`), or **lecture audio recordings** (`MP3`, `M4A`, `WAV`, `OGG`, `AAC`, `FLAC`, `WebM`) into an **Import Brief** modal (or select via Tauri's native file dialog).
  3. **Raw Text Paste:** Paste syllabus text, LMS instructions, or bullet points into a text area in the same modal.
* **Lecture Audio & Verbal Assignment Handling:**
  * **Dual-Path Multimodal Upload:** Small files (`< 15 MB`) are sent inline (Base64) to `gemini-2.5-flash`; large lecture recordings (`≥ 15 MB`, up to 2 GB / ~9.5 hours of audio) are streamed directly from disk by Rust via the **Gemini Files API** (resumable upload → `fileUri` → automatic cleanup after extraction), avoiding browser/WebView memory bloat.
  * **Relative Date Resolution:** Rust injects the current local date (`chrono`) and an optional user-provided recording date into the prompt so spoken deadlines (e.g., *"due next Friday"*) resolve to accurate ISO dates.
  * **Source Timestamps & Quote Verification:** For audio imports, Gemini attaches an optional `source_timestamp` (e.g., `"48:30"`) and brief transcript quote in task `notes` so students can verify spoken instructions.
  * **Multi-Assignment Extraction:** A single lecture recording (or syllabus) can yield multiple detected assignments (`assignments: [...]`). Each assignment appears as a toggleable, editable draft group in the **Preview & Confirm** checklist.
  * **Non-Blocking Progress Feedback:** `extract_brief` emits Tauri `extract-progress` events (`uploading` → `analyzing` → `ready`) so long lecture uploads display clear progress in `ImportBriefModal`.
* **Context-Aware AI Filing:**
  * Rust sends the image/PDF/audio payload or text alongside the user's existing folder tree (`Courses` and `Topics`) to the Gemini API.
  * If imported while inside a `Course` or `Topic` folder, defaults to placing the new `Assignment`(s) under that active path.
  * If imported from the root screen, matches an existing `Course` and `Topic` or proposes creating new ones.
* **Intelligent Task Decomposition:** Breaks multi-step prompts into discrete, logical sub-task cards (e.g., separating *Environment Setup*, *Core Implementation*, *Edge-Case Testing*, and *Report Submission*) rather than dumping the entire brief into one card.
* **Human-in-the-Loop Preview Drawer:** Displays each detected `Course`, `Topic`, `Assignment` title, `due_date`, and proposed task cards (with optional audio timestamp pills) in an editable review checklist before committing them to SQLite.

### 3.4 User-Configured AI Settings (Bring Your Own Key & Model)
* **Zero Bundled Keys:** Prism Kanban ships with no developer API key. AI extraction is strictly **Bring Your Own Key (BYOK)**—requests go directly from the user's PC to their chosen provider.
* **Supported Providers & Custom Models:**
  * **Google Gemini** (recommended default for full multimodal support: screenshots, PDFs, and native lecture audio via Gemini Files API; user-editable model ID such as `gemini-2.5-flash` or `gemini-2.5-pro`).
  * **OpenAI** (e.g., `gpt-4o-mini`, `gpt-4o` for vision/text).
  * **Anthropic Claude** (e.g., `claude-sonnet-4` for vision/PDF/text).
  * **Custom / OpenAI-Compatible (Ollama, OpenRouter, LM Studio, etc.):** User-supplied base URL (e.g., `http://localhost:11434/v1`) and model name for fully local or third-party inference without an external key.
* **Secure Local Storage:** API keys are stored natively in **Windows Credential Manager** via Rust's `keyring` crate (never written to plaintext config files or bundled in builds). Non-sensitive preferences (`provider`, `model_id`, `base_url`, `theme`) live in SQLite's `app_settings` table.
* **Test Connection & Capability Indicators:** The Settings modal includes a **Test Connection** action verifying credentials, latency, and modality support (`Vision`, `PDF`, `Audio`).
* **Unconfigured Guardrail:** Triggering `Import Brief` or `Ctrl + V` without a configured key/local endpoint opens an inline prompt routing directly to **AI Settings**.

### 3.5 Deterministic Scheduling, Timetable & Focus Mode (Lapang Engine — Option A)
* **Unified Top-Bar Navigation:** `Boards` | `Schedule` | `Timetable` mode switcher in `BreadcrumbBar`, plus launching **Focus Mode** directly from any Kanban card or scheduled session.
* **2-Tier University Timetable Importer:** Ports Lapang's pure-TypeScript Tier-1 offline parser (`.ics`, Malaysian university portal HTML `colspan` tables, Bahasa Melayu + English weekdays, 12h/24h/military times, Malaysian public holidays) + Tier-2 fallback routed through Prism Kanban's BYOK AI backend.
* **Deterministic 2-Phase Backward Scheduler:** Ports Lapang's pure-TypeScript `schedule/` engine (locked to `Asia/Kuala_Lumpur` `YYYY-MM-DD` / `HH:MM` plain strings) to slot Kanban tasks (`estimated_minutes`) backward from each assignment's `due_date - bufferDays` into real free gaps (*masa lapang*) with 0 collisions, 1-tap **Reshuffle**, **"I have time" (15–90m)** quick-pick, and **Missed-session check-in**.
* **Ambient Focus Mode:** Fullscreen-friendly flat countdown ring anchored to the task's rubric notes or lecture audio quote (`48:30`), with end chime, screen wake-lock, and finish choices (`Step complete`, `+15 min`, `Not finished`).
* **Exports:** RFC 5545 `.ics` calendar export and WhatsApp group progress summary copy.

### 3.6 Mobile Offline PWA & Firebase Cross-Device Sync
* **One Codebase, Two Targets:** The same Vite + React frontend runs natively on Windows (Tauri v2 + SQLite + Windows Credential Manager) and as an installable **Mobile/Web PWA** (IndexedDB storage adapter + Service Worker offline cache + PWA `share_target` for sharing PDFs, screenshots, or voice memos directly from WhatsApp or Google Classroom).
* **Offline-First & Offline Brief Queue:** All changes persist locally first (`updated_at`, monotonic `rev`, `deleted_at` tombstones). Briefs captured while offline queue locally on the phone and extract + sync automatically when connectivity returns.
* **Firebase Auth + Cloud Firestore (Spark Free Plan):** Owner-scoped `firestore.rules` syncing `folders`, `columns`, `tasks`, `timetable`, and `scheduled_sessions` in real time across PC/tablet and phone. Supports Email/Password (seamless in both Tauri WebView2 and mobile PWA) + Google Sign-In.
* **Strict BYOK Privacy:** API keys remain strictly device-local (Windows Credential Manager on PC, local device storage on phone) and are never uploaded to Firestore or included in JSON backups.
* **Adaptive Mobile Theme & Schedule-First Navigation:** Uses Lapang's **Fresh Mint · Light & Charcoal Dark** palette (`#F5FBF7` / `#FFFFFF` / `#12B886` Mint + `#FFD43B` Lemon quick-win on Light; `#121416` / `#1B1E21` / `#34D399` Mint on Dark). The Desktop/Tablet workspace defaults to Charcoal Dark Mode and opens on Kanban Boards, while the Mobile PWA defaults to flat **Fresh Mint Light Mode** and is **Schedule & Timetable-first**, opening directly to `Today` (`Now | Week` + Up Next + free gaps) with a 5-slot bottom bar (`Today`, `Timetable`, centered `+` quick brief capture, `Boards` for Prism Kanban, and `Sync`). Focus Mode launches directly from `Start Focus` on Up Next or any task card.

---

## 4. Technical Architecture

### 4.1 Stack & Crates
* **Desktop Framework:** **Tauri v2** (`tauri`, `@tauri-apps/api`, `tauri-plugin-dialog`)
* **Frontend:** React 18+, TypeScript, Vite, Tailwind CSS, `@dnd-kit/core`, `@dnd-kit/sortable`, and `lucide-react`
* **Rust Backend Crates (`src-tauri/Cargo.toml`):**
  * `rusqlite = { version = "0.32", features = ["bundled"] }` — Embedded SQLite with zero external runtime dependencies
  * `tokio = { version = "1", features = ["full"] }` — Async runtime for non-blocking AI API calls
  * `reqwest = { version = "0.12", features = ["json", "rustls-tls", "stream"] }` — HTTP client for Gemini REST API calls & streaming large audio files via Gemini Files API (`tokio::fs` + `reqwest::Body`)
  * `serde = { version = "1", features = ["derive"] }` & `serde_json = "1"` — IPC and AI JSON serialization
  * `arboard = "3"` & `image = "0.25"` — Native Windows clipboard image reading and PNG encoding
  * `base64 = "0.22"` — Inline multimodal payload encoding
  * `uuid = { version = "1", features = ["v4"] }` — Primary key generation
  * `chrono = "0.4"` — Local timestamps and relative deadline resolution
  * `keyring = "3"` — Native Windows Credential Manager storage for user-supplied API keys (BYOK; zero bundled keys)

### 4.2 Database Schema (Embedded SQLite)
Stored in Tauri's `app_local_data_dir()` (or `./data/prism-kanban.db` during `cargo tauri dev`) with `PRAGMA foreign_keys = ON;`:

```sql
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('course', 'topic', 'assignment')),
    due_date TEXT,
    summary TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS columns (
    id TEXT PRIMARY KEY,
    folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
    column_id TEXT NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High')),
    due_date TEXT,
    notes TEXT,
    estimated_minutes INTEGER NOT NULL DEFAULT 45,
    source_timestamp TEXT,
    source_file TEXT,
    source_quote TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS timetable_config (
    id TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_sessions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'partly', 'skipped'))
);
```

### 4.3 AI Structured Output JSON Schema (Default: `gemini-2.5-flash` / User-Configured Model)
Enforced via Gemini's `generationConfig.responseMimeType = "application/json"` and `responseSchema` (and equivalent JSON Schema / structured-output modes on OpenAI-compatible & Anthropic providers, with capability checks for audio-capable models):

```json
{
  "assignments": [
    {
      "course_name": "Data Structures",
      "topic_name": "Trees",
      "assignment": {
        "title": "Lab 2: Binary Search Trees",
        "due_date": "2026-12-22",
        "summary": "Implement balanced BST insertion, deletion, and traversal with unit tests."
      },
      "tasks": [
        {
          "title": "Implement insert, search, and delete methods",
          "priority": "High",
          "status": "To Do",
          "due_date": "2026-12-20",
          "source_timestamp": "48:30",
          "notes": "Must handle duplicate keys per rubric section 2."
        },
        {
          "title": "Write unit tests for edge cases and empty trees",
          "priority": "Medium",
          "status": "To Do",
          "due_date": "2026-12-21",
          "source_timestamp": "51:05",
          "notes": "Minimum 90% branch coverage required."
        }
      ]
    },
    {
      "course_name": "Data Structures",
      "topic_name": "Trees",
      "assignment": {
        "title": "Quiz 3: Red-Black Trees",
        "due_date": "2026-12-19",
        "summary": "In-class quiz covering rotation and recoloring cases."
      },
      "tasks": [
        {
          "title": "Review red-black tree rotation & recoloring cases",
          "priority": "High",
          "status": "To Do",
          "due_date": "2026-12-18",
          "source_timestamp": "05:10",
          "notes": "Mentioned at start of lecture."
        }
      ]
    }
  ]
}
```

### 4.4 Tauri IPC Commands (`#[tauri::command]`)
Frontend communicates with Rust via `invoke()` from `@tauri-apps/api/core`:
* `get_folder_tree()` — Returns the full folder hierarchy with nested task completion counts.
* `create_folder(parent_id, name, kind, due_date, summary)` — Creates a folder and auto-seeds default `To Do`, `Doing`, and `Done` columns when `kind == "assignment"`.
* `update_folder(id, name, parent_id, due_date, summary, sort_order)` / `delete_folder(id)` — Updates or cascades deletion of a folder.
* `get_board_data(folder_id, rollup)` — Returns columns and tasks for an Assignment (or aggregated tasks across all descendant assignments when `rollup == true`).
* `create_column` / `update_column` / `delete_column` — Manages custom columns on an assignment board.
* `create_task` / `update_task` / `move_task(task_id, target_column_id, new_sort_order)` / `delete_task` — Handles task CRUD and atomic drag-and-drop reordering.
* `read_clipboard_image()` — Reads an image from the Windows clipboard via `arboard`, encodes it as PNG Base64, and returns it (or `None` if clipboard holds text/empty).
* `extract_brief(source_type, payload, mime_type, active_folder_id, recording_date)` — Async command (`source_type`: `"clipboard_image" | "file_path" | "text"`). Streams files `≥ 15 MB` directly from disk via the Gemini Files API, emits `extract-progress` events, calls `gemini-2.5-flash` with Structured Outputs, and returns `Vec<ExtractionDraft>`.
* `commit_extracted_brief(drafts)` — Commits an array of user-reviewed Course/Topic/Assignment drafts and task cards inside a single SQLite transaction.
* `get_ai_settings()` — Returns active `provider`, `model_id`, `base_url`, and boolean `has_api_key` (never returns the raw secret to the frontend).
* `save_ai_settings(provider, model_id, base_url, api_key)` — Persists provider/model config in `app_settings` and stores `api_key` in Windows Credential Manager via `keyring`.
* `delete_api_key(provider)` — Removes the stored API key from Windows Credential Manager.
* `test_ai_connection()` — Validates the active provider/model/key and returns latency + supported modalities (`vision`, `pdf`, `audio`).
* `get_all_tasks_for_scheduling()` — Returns all non-deleted tasks with `estimated_minutes` and column status for the Lapang scheduler.
* `get_timetable()` / `save_timetable(data_json)` — Reads and updates the weekly university timetable, study boundaries, and holiday rules in `timetable_config`.
* `get_scheduled_sessions()` / `replace_scheduled_sessions(sessions)` / `update_session_status(id, status)` — Persists deterministic study blocks (`planned | done | missed`) in `scheduled_sessions`.
* `export_workspace_json()` / `import_workspace_json(snapshot)` — Exports and merges workspace folders, columns, tasks, timetable, and sessions using `rev` + `updated_at` conflict resolution (strictly excludes AI API keys).

---

## 5. Project Directory Structure

```text
prism-kanban/
├── .env.example                 # Optional VITE_FIREBASE_* config template (.env is gitignored)
├── firestore.rules              # Owner-scoped Cloud Firestore rules (blocks apiKey/api_key fields)
├── public/
│   ├── manifest.webmanifest     # Mobile PWA manifest + Web Share Target
│   ├── sw.js                    # Offline app-shell Service Worker + share-target handler
│   ├── icon-192.png
│   └── icon-512.png
├── src-tauri/
│   ├── Cargo.toml               # Rust dependencies (tauri v2, rusqlite, arboard, reqwest, keyring)
│   ├── tauri.conf.json          # Window config, app identifier, CSP, permissions
│   ├── capabilities/
│   │   └── default.json         # Tauri v2 window/fullscreen/dialog ACL permissions
│   └── src/
│       ├── main.rs              # Windows entry point
│       ├── lib.rs               # Tauri builder, state setup, command registration
│       ├── db.rs                # SQLite schema, idempotent migrations, seed data, snapshot sync
│       ├── models.rs            # Serde structs for Folders, Columns, Tasks, Timetable, Sessions
│       ├── clipboard.rs         # Native Windows clipboard image capture via arboard
│       ├── settings.rs          # BYOK provider/model config & keyring Credential Manager storage
│       └── ai_extractor.rs      # Multi-provider async AI client & JSON schema builder
├── src/
│   ├── main.tsx                 # React entry + conditional PWA Service Worker registration
│   ├── App.tsx                  # Responsive desktop/mobile shell, hotkeys, sync & reshuffle wiring
│   ├── types.ts                 # TypeScript interfaces matching Rust & IndexedDB models
│   ├── api/
│   │   ├── client.ts            # Unified dual-target client (Tauri IPC on desktop, IndexedDB/BrowserAI on web)
│   │   └── tauri.ts             # Compatibility re-export from client.ts
│   ├── lib/
│   │   ├── lapang/              # Ported Lapang pure-TS scheduler, timetable parsers, holidays, .ics, bridge & tests
│   │   ├── web/                 # IndexedDB store (idbStore.ts) & device-only browser BYOK extractor (browserAi.ts)
│   │   └── sync/                # Firebase app init (firebase.ts) & real-time snapshot sync hook (syncEngine.ts)
│   └── components/
│       ├── BreadcrumbBar.tsx    # Top navigation path, Boards|Schedule|Timetable switcher, sync pill, Import
│       ├── FolderDrawer.tsx     # Auto-collapsing slide-over Course/Topic/Assignment tree
│       ├── FolderGridView.tsx   # Child folder cards with completion progress bars
│       ├── KanbanBoard.tsx      # @dnd-kit multi-column drag-and-drop board
│       ├── TaskCard.tsx         # Draggable card with inline edit, priority, duration & Start Focus
│       ├── TaskDetailDrawer.tsx # Task editor with estimated_minutes chips, audio quote & Start Focus
│       ├── ScheduleView.tsx     # Lapang Today's Lapang proportional timeline + Week 3D/7D timegrid
│       ├── TimetableView.tsx    # Lapang WeeklyClassGrid + 2-tier importer + study boundaries
│       ├── FocusView.tsx        # Ambient countdown ring, Wake Lock, end chime & anchored quote
│       ├── MobileShell.tsx      # Schedule-centric <768px PWA shell with 5-slot bottom tab bar
│       ├── CloudSyncPanel.tsx   # Firebase Auth, Sync Now, JSON export/import & Lapang backup import
│       ├── ImportBriefModal.tsx # File/audio/text/clipboard extractor + offline brief queue
│       ├── SettingsModal.tsx    # AI Model (BYOK) & Cloud Sync & Backup tabs
│       └── lapang/              # SlidingSegmented, EditMode, WeeklyClassGrid, WeeklyClassCard, useGridDrag
├── package.json
└── tsconfig.json
```

---

## 6. Phased Implementation Roadmap

### Phase 1: Tauri v2 Scaffold & Embedded SQLite Core
1. Initialize the Tauri v2 + React + TypeScript project structure (`src-tauri` and `src`).
2. Implement `db.rs` with `rusqlite` (`bundled`), creating `folders`, `columns`, and `tasks` tables and seeding sample coursework (`Data Structures › Trees › Lab 2: Binary Search Trees`).
3. Expose folder, column, and task CRUD + atomic reordering commands in `lib.rs`.

### Phase 2: Dual-Screen UI & Mouse Drag-and-Drop
1. Build the **Breadcrumb Bar**, auto-collapsing **Slide-Over Folder Drawer** (`B` shortcut), and `F11` borderless fullscreen toggle using Tauri's `Window` API.
2. Build the **Folder Grid View** with completion progress bars and the **"Roll-Up Board"** toggle on Course/Topic views.
3. Build the **Kanban Board** using `@dnd-kit` for smooth mouse drag-and-drop across columns, inline card editing, and a task detail drawer.

### Phase 3: Native Clipboard, BYOK AI Settings & Multimodal Extractor
1. Implement `settings.rs` using `keyring` (Windows Credential Manager) + SQLite `app_settings` and build `SettingsModal.tsx` so users configure their own provider, custom model ID, optional base URL, and API key with connection testing.
2. Implement `clipboard.rs` using `arboard` + `image` so pressing `Ctrl + V` anywhere in the app captures Windows Snipping Tool screenshots natively.
3. Implement `ai_extractor.rs` using `reqwest` + `serde_json` to route requests using the user's configured provider/model/key—sending inline PNG/JPG/WebP/PDF/small audio bytes, streaming large lecture audio recordings (`≥ 15 MB`) via the Gemini Files API, or sending pasted text with Structured Outputs JSON Schema.
4. Build `ImportBriefModal.tsx` with drag-and-drop file/audio upload, optional recording date field, raw text input, upload/analysis progress indicator, unconfigured-key guardrail, and the editable multi-assignment **Preview & Confirm** checklist (with audio timestamp badges) wired to `commit_extracted_brief`.

### Phase 4: Verification & Release Build
1. Run `cargo tauri dev`, drag the window onto the extended Spacedesk tablet monitor, toggle fullscreen (`F11`), and verify mouse drag-and-drop responsiveness.
2. Verify BYOK AI setup in `SettingsModal`, test connection latency/capabilities, and test `Win + Shift + S` → `Ctrl + V` screenshot extraction, PDF assignment import, lecture audio file extraction (`.m4a`/`.mp3`), and SQLite persistence across app restarts.
3. Build the standalone Windows release binary with `cargo tauri build`.

### Phase 5: Lapang Deterministic Scheduling, Timetable & Ambient Focus
1. Extend SQLite (`db.rs` / `models.rs`) with `estimated_minutes`, `timetable_config`, `scheduled_sessions`, and `WorkspaceSnapshot` export/import.
2. Port Lapang's pure-TypeScript scheduler, 2-tier timetable importer, Malaysian public holidays, `.ics` export, and WhatsApp summary into `src/lib/lapang/` with `bridge.ts`.
3. Build `ScheduleView.tsx` (`Today's Lapang` proportional timeline + `Week Plan` 3D/7D timegrid), `TimetableView.tsx` (ProReg `WeeklyClassGrid` + 2-tier importer + boundaries), and `FocusView.tsx`.

### Phase 6: Mobile Offline PWA & Firebase Cross-Device Sync
1. Introduce `src/api/client.ts` switching cleanly between Tauri SQLite/Keyring on desktop and IndexedDB (`idbStore.ts`) + device-only `browserAi.ts` + Offline Brief Queue on mobile browsers.
2. Add `MobileShell.tsx` (Fresh Mint Light Mode default, 5-slot bottom bar `Today | Timetable | + | Boards | Sync`), `public/manifest.webmanifest`, and `public/sw.js`.
3. Add optional Firebase Auth + Cloud Firestore sync (`src/lib/sync/`, `firestore.rules`, `.env.example`) and **Import Lapang Backup (`.json`)**.
import type { UnlistenFn } from "@tauri-apps/api/event";
import { markHasLocalEdits, recordTombstone } from "../lib/sync/tombstones";
import type {
  AiSettingsView,
  BoardData,
  Column,
  ConnectionTestResult,
  ExtractProgressEvent,
  ExtractionDraft,
  Folder,
  FolderKind,
  FolderNode,
  Priority,
  SaveAiSettingsInput,
  ScheduledSession,
  SessionStatus,
  Task,
  ThemeMode,
  TimetableRecord,
  UpcomingDeadline,
  WorkspaceSnapshot,
} from "../types";
import type { ParsedTimetableClass } from "../lib/lapang/timetable/types";
import {
  deleteBrowserAiProfile,
  deleteBrowserApiKey,
  extractTimetableImageWithByok,
  getBrowserAiSettings,
  parseTimetableAiJson,
  runBrowserExtraction,
  saveBrowserAiSettings,
  setBrowserActiveAiProfile,
  testBrowserAiConnection,
} from "../lib/web/browserAi";
import {
  idbCommitExtractedBrief,
  idbCreateColumn,
  idbCreateFolder,
  idbCreateTask,
  idbDeleteColumn,
  idbDeleteFolder,
  idbDeleteTask,
  idbEnqueueOfflineBrief,
  idbExportWorkspaceJson,
  idbGetAllTasksForScheduling,
  idbGetBoardData,
  idbGetFolderTree,
  idbGetScheduledSessions,
  idbGetTheme,
  idbGetTimetable,
  idbGetUpcomingDeadlines,
  idbImportWorkspaceJson,
  idbListOfflineBriefs,
  idbMoveTask,
  idbRemoveOfflineBrief,
  idbReplaceScheduledSessions,
  idbSaveTheme,
  idbSaveTimetable,
  idbUpdateColumn,
  idbUpdateFolder,
  idbUpdateSessionStatus,
  idbUpdateTask,
} from "../lib/web/idbStore";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

type ProgressListener = (event: ExtractProgressEvent) => void;
const webProgressListeners = new Set<ProgressListener>();

function emitWebProgress(event: ExtractProgressEvent) {
  for (const cb of webProgressListeners) cb(event);
}

type MutationListener = () => void;
const mutationListeners = new Set<MutationListener>();
let suppressNotifyDepth = 0;

export function onWorkspaceMutated(cb: MutationListener): () => void {
  mutationListeners.add(cb);
  return () => {
    mutationListeners.delete(cb);
  };
}

export async function runWithoutSyncNotification<T>(fn: () => Promise<T>): Promise<T> {
  suppressNotifyDepth += 1;
  try {
    return await fn();
  } finally {
    suppressNotifyDepth = Math.max(0, suppressNotifyDepth - 1);
  }
}

function notifyWorkspaceMutated() {
  if (suppressNotifyDepth > 0) return;
  markHasLocalEdits();
  for (const cb of mutationListeners) cb();
}

export const api = {
  getFolderTree: () =>
    isTauri() ? tauriInvoke<FolderNode[]>("get_folder_tree") : idbGetFolderTree(),

  getUpcomingDeadlines: () =>
    isTauri()
      ? tauriInvoke<UpcomingDeadline[]>("get_upcoming_deadlines")
      : idbGetUpcomingDeadlines(),

  createFolder: async (params: {
    parentId: string | null;
    name: string;
    kind: FolderKind;
    dueDate?: string | null;
    summary?: string | null;
  }) => {
    const res = await (isTauri()
      ? tauriInvoke<Folder>("create_folder", {
          parentId: params.parentId,
          name: params.name,
          kind: params.kind,
          dueDate: params.dueDate ?? null,
          summary: params.summary ?? null,
        })
      : idbCreateFolder(params));
    notifyWorkspaceMutated();
    return res;
  },

  updateFolder: async (params: {
    id: string;
    name?: string;
    parentId?: string | null;
    dueDate?: string | null;
    summary?: string | null;
    sortOrder?: number;
  }) => {
    const res = await (isTauri()
      ? tauriInvoke<Folder>("update_folder", {
          id: params.id,
          name: params.name ?? null,
          parentId: params.parentId === undefined ? null : params.parentId,
          dueDate: params.dueDate === undefined ? null : params.dueDate,
          summary: params.summary === undefined ? null : params.summary,
          sortOrder: params.sortOrder ?? null,
        })
      : idbUpdateFolder(params));
    notifyWorkspaceMutated();
    return res;
  },

  deleteFolder: async (id: string) => {
    await (isTauri() ? tauriInvoke<void>("delete_folder", { id }) : idbDeleteFolder(id));
    if (suppressNotifyDepth === 0) recordTombstone("folders", id);
    notifyWorkspaceMutated();
  },

  getBoardData: (folderId: string, rollup: boolean) =>
    isTauri()
      ? tauriInvoke<BoardData>("get_board_data", { folderId, rollup })
      : idbGetBoardData(folderId, rollup),

  createColumn: async (folderId: string, name: string) => {
    const res = await (isTauri()
      ? tauriInvoke<Column>("create_column", { folderId, name })
      : idbCreateColumn(folderId, name));
    notifyWorkspaceMutated();
    return res;
  },

  updateColumn: async (id: string, name: string) => {
    const res = await (isTauri()
      ? tauriInvoke<Column>("update_column", { id, name })
      : idbUpdateColumn(id, name));
    notifyWorkspaceMutated();
    return res;
  },

  deleteColumn: async (id: string) => {
    await (isTauri() ? tauriInvoke<void>("delete_column", { id }) : idbDeleteColumn(id));
    if (suppressNotifyDepth === 0) recordTombstone("columns", id);
    notifyWorkspaceMutated();
  },

  createTask: async (params: {
    folderId: string;
    columnId: string;
    title: string;
    priority?: Priority;
    dueDate?: string | null;
    notes?: string | null;
    estimatedMinutes?: number;
  }) => {
    const res = await (isTauri()
      ? tauriInvoke<Task>("create_task", {
          folderId: params.folderId,
          columnId: params.columnId,
          title: params.title,
          priority: params.priority ?? "Medium",
          dueDate: params.dueDate ?? null,
          notes: params.notes ?? null,
          estimatedMinutes: params.estimatedMinutes ?? 45,
        })
      : idbCreateTask(params));
    notifyWorkspaceMutated();
    return res;
  },

  updateTask: async (params: {
    id: string;
    title?: string;
    priority?: Priority;
    dueDate?: string | null;
    notes?: string | null;
    columnId?: string;
    estimatedMinutes?: number;
  }) => {
    const res = await (isTauri()
      ? tauriInvoke<Task>("update_task", {
          id: params.id,
          title: params.title ?? null,
          priority: params.priority ?? null,
          dueDate: params.dueDate === undefined ? null : params.dueDate,
          notes: params.notes === undefined ? null : params.notes,
          columnId: params.columnId ?? null,
          estimatedMinutes: params.estimatedMinutes ?? null,
        })
      : idbUpdateTask(params));
    notifyWorkspaceMutated();
    return res;
  },

  moveTask: async (taskId: string, targetColumnId: string, newSortOrder: number) => {
    await (isTauri()
      ? tauriInvoke<void>("move_task", { taskId, targetColumnId, newSortOrder })
      : idbMoveTask(taskId, targetColumnId, newSortOrder));
    notifyWorkspaceMutated();
  },

  deleteTask: async (id: string) => {
    await (isTauri() ? tauriInvoke<void>("delete_task", { id }) : idbDeleteTask(id));
    if (suppressNotifyDepth === 0) recordTombstone("tasks", id);
    notifyWorkspaceMutated();
  },

  readClipboardImage: async () =>
    isTauri() ? tauriInvoke<string | null>("read_clipboard_image") : null,

  extractBrief: async (params: {
    sourceType: "clipboard_image" | "file_path" | "text" | "file_base64";
    payload: string;
    mimeType?: string | null;
    fileName?: string | null;
    activeFolderId?: string | null;
    recordingDate?: string | null;
  }): Promise<ExtractionDraft[]> => {
    if (isTauri() && params.sourceType !== "file_base64") {
      return tauriInvoke<ExtractionDraft[]>("extract_brief", {
        sourceType: params.sourceType,
        payload: params.payload,
        mimeType: params.mimeType ?? null,
        activeFolderId: params.activeFolderId ?? null,
        recordingDate: params.recordingDate ?? null,
      });
    }
    const tree = await idbGetFolderTree();
    return runBrowserExtraction({
      tree,
      sourceType: params.sourceType,
      payload: params.payload,
      mimeType: params.mimeType,
      fileName: params.fileName,
      recordingDate: params.recordingDate,
      onProgress: (stage, percent, message) => emitWebProgress({ stage, percent, message }),
    });
  },

  extractTimetableImage: async (
    base64: string,
    mimeType: string
  ): Promise<ParsedTimetableClass[]> => {
    if (isTauri()) {
      const raw = await tauriInvoke<string>("extract_timetable_image", {
        base64Data: base64,
        mimeType,
      });
      return parseTimetableAiJson(raw);
    }
    return extractTimetableImageWithByok(base64, mimeType);
  },

  commitExtractedBrief: async (drafts: ExtractionDraft[]) => {
    const res = await (isTauri()
      ? tauriInvoke<string[]>("commit_extracted_brief", { drafts })
      : idbCommitExtractedBrief(drafts));
    notifyWorkspaceMutated();
    return res;
  },

  getAiSettings: async (): Promise<AiSettingsView> => {
    if (isTauri()) return tauriInvoke<AiSettingsView>("get_ai_settings");
    const theme = (await idbGetTheme()) ?? "light";
    return getBrowserAiSettings(theme);
  },

  saveAiSettings: async (input: SaveAiSettingsInput): Promise<AiSettingsView> => {
    if (isTauri()) return tauriInvoke<AiSettingsView>("save_ai_settings", { input });
    const theme = (await idbGetTheme()) ?? "light";
    return saveBrowserAiSettings(input, theme);
  },

  deleteApiKey: async (provider: string): Promise<AiSettingsView> => {
    if (isTauri()) return tauriInvoke<AiSettingsView>("delete_api_key", { provider });
    const theme = (await idbGetTheme()) ?? "light";
    return deleteBrowserApiKey(provider as AiSettingsView["provider"], theme);
  },

  setActiveAiProfile: async (profileId: string): Promise<AiSettingsView> => {
    if (isTauri()) return tauriInvoke<AiSettingsView>("set_active_ai_profile", { profileId });
    const theme = (await idbGetTheme()) ?? "light";
    return setBrowserActiveAiProfile(profileId, theme);
  },

  deleteAiProfile: async (profileId: string): Promise<AiSettingsView> => {
    if (isTauri()) return tauriInvoke<AiSettingsView>("delete_ai_profile", { profileId });
    const theme = (await idbGetTheme()) ?? "light";
    return deleteBrowserAiProfile(profileId, theme);
  },

  getSavedTheme: async (): Promise<ThemeMode | null> => {
    if (isTauri()) {
      const s = await tauriInvoke<AiSettingsView>("get_ai_settings");
      return s.theme;
    }
    return idbGetTheme();
  },

  saveTheme: (theme: ThemeMode) =>
    isTauri() ? tauriInvoke<void>("save_theme", { theme }) : idbSaveTheme(theme),

  testAiConnection: () =>
    isTauri()
      ? tauriInvoke<ConnectionTestResult>("test_ai_connection")
      : testBrowserAiConnection(),

  getAllTasksForScheduling: () =>
    isTauri()
      ? tauriInvoke<Task[]>("get_all_tasks_for_scheduling")
      : idbGetAllTasksForScheduling(),

  getTimetable: () =>
    isTauri() ? tauriInvoke<TimetableRecord | null>("get_timetable") : idbGetTimetable(),

  saveTimetable: async (dataJson: string) => {
    const res = await (isTauri()
      ? tauriInvoke<TimetableRecord>("save_timetable", { dataJson })
      : idbSaveTimetable(dataJson));
    notifyWorkspaceMutated();
    return res;
  },

  getScheduledSessions: () =>
    isTauri()
      ? tauriInvoke<ScheduledSession[]>("get_scheduled_sessions")
      : idbGetScheduledSessions(),

  replaceScheduledSessions: async (sessions: ScheduledSession[]) => {
    const res = await (isTauri()
      ? tauriInvoke<ScheduledSession[]>("replace_scheduled_sessions", { sessions })
      : idbReplaceScheduledSessions(sessions));
    notifyWorkspaceMutated();
    return res;
  },

  updateSessionStatus: async (id: string, status: SessionStatus) => {
    await (isTauri()
      ? tauriInvoke<void>("update_session_status", { id, status })
      : idbUpdateSessionStatus(id, status));
    notifyWorkspaceMutated();
  },

  exportWorkspaceJson: () =>
    isTauri()
      ? tauriInvoke<WorkspaceSnapshot>("export_workspace_json")
      : idbExportWorkspaceJson(),

  importWorkspaceJson: async (snapshot: WorkspaceSnapshot) => {
    await (isTauri()
      ? tauriInvoke<void>("import_workspace_json", { snapshot })
      : idbImportWorkspaceJson(snapshot));
    notifyWorkspaceMutated();
  },
};

export const offlineBriefQueue = {
  enqueue: idbEnqueueOfflineBrief,
  list: idbListOfflineBriefs,
  remove: idbRemoveOfflineBrief,
};

export async function openBriefFileDialog(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: "Briefs & Lecture Audio",
        extensions: [
          "png",
          "jpg",
          "jpeg",
          "webp",
          "pdf",
          "mp3",
          "m4a",
          "wav",
          "ogg",
          "aac",
          "flac",
          "webm",
        ],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickWebBriefFile(
  accept = "image/*,application/pdf,audio/*"
): Promise<{ name: string; mimeType: string; base64: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        resolve({
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          base64: result,
        });
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

export async function toggleWindowFullscreen(): Promise<boolean> {
  if (isTauri()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const isFull = await win.isFullscreen();
    await win.setFullscreen(!isFull);
    return !isFull;
  }
  if (!document.fullscreenElement) {
    await document.documentElement.requestFullscreen?.();
    return true;
  }
  await document.exitFullscreen?.();
  return false;
}

export async function onExtractProgress(
  cb: (event: ExtractProgressEvent) => void
): Promise<UnlistenFn> {
  if (isTauri()) {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<ExtractProgressEvent>("extract-progress", (e) => cb(e.payload));
  }
  webProgressListeners.add(cb);
  return () => {
    webProgressListeners.delete(cb);
  };
}

export async function onNativeFileDrop(
  cb: (paths: string[]) => void
): Promise<UnlistenFn> {
  if (!isTauri()) {
    return () => {};
  }
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === "drop" && event.payload.paths.length > 0) {
      cb(event.payload.paths);
    }
  });
}

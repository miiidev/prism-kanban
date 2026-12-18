import type { SyncTombstones, WorkspaceSnapshot } from "../../types";

export const SYNC_TOMBSTONES_KEY = "prism.sync.tombstones.v1";
export const SYNC_DIRTY_KEY = "prism.sync.dirty";
export const SYNC_HAS_LOCAL_EDITS_KEY = "prism.sync.hasLocalEdits";

export type TombstoneKind = keyof SyncTombstones;

export function emptyTombstones(): SyncTombstones {
  return { folders: {}, columns: {}, tasks: {} };
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function loadTombstones(): SyncTombstones {
  const storage = getStorage();
  if (!storage) return emptyTombstones();
  try {
    const raw = storage.getItem(SYNC_TOMBSTONES_KEY);
    if (!raw) return emptyTombstones();
    const parsed = JSON.parse(raw) as Partial<SyncTombstones>;
    return {
      folders: parsed.folders && typeof parsed.folders === "object" ? { ...parsed.folders } : {},
      columns: parsed.columns && typeof parsed.columns === "object" ? { ...parsed.columns } : {},
      tasks: parsed.tasks && typeof parsed.tasks === "object" ? { ...parsed.tasks } : {},
    };
  } catch {
    return emptyTombstones();
  }
}

export function saveTombstones(t: SyncTombstones): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SYNC_TOMBSTONES_KEY, JSON.stringify(t));
  } catch {
    // Ignore storage quota errors
  }
}

export function pruneTombstones(
  t: SyncTombstones,
  maxAgeDays = 30,
  nowMs = Date.now()
): SyncTombstones {
  const cutoffMs = nowMs - maxAgeDays * 24 * 60 * 60 * 1000;
  const pruneMap = (map: Record<string, string>) => {
    const out: Record<string, string> = {};
    for (const [id, iso] of Object.entries(map)) {
      const ts = Date.parse(iso);
      if (Number.isNaN(ts) || ts >= cutoffMs) {
        out[id] = iso;
      }
    }
    return out;
  };
  return {
    folders: pruneMap(t.folders),
    columns: pruneMap(t.columns),
    tasks: pruneMap(t.tasks),
  };
}

export function mergeTombstones(
  a?: Partial<SyncTombstones>,
  b?: Partial<SyncTombstones>,
  maxAgeDays = 30,
  nowMs = Date.now()
): SyncTombstones {
  const mergeKind = (
    m1?: Record<string, string>,
    m2?: Record<string, string>
  ): Record<string, string> => {
    const out: Record<string, string> = { ...(m1 ?? {}) };
    for (const [id, iso] of Object.entries(m2 ?? {})) {
      if (!out[id] || iso > out[id]) {
        out[id] = iso;
      }
    }
    return out;
  };
  return pruneTombstones(
    {
      folders: mergeKind(a?.folders, b?.folders),
      columns: mergeKind(a?.columns, b?.columns),
      tasks: mergeKind(a?.tasks, b?.tasks),
    },
    maxAgeDays,
    nowMs
  );
}

export function recordTombstone(
  kind: TombstoneKind,
  id: string,
  deletedAt = new Date().toISOString()
): SyncTombstones {
  const current = loadTombstones();
  const next = pruneTombstones({
    ...current,
    [kind]: {
      ...current[kind],
      [id]: deletedAt,
    },
  });
  saveTombstones(next);
  return next;
}

export function filterSnapshotByTombstones(
  snapshot: WorkspaceSnapshot,
  tombstones: SyncTombstones
): WorkspaceSnapshot {
  const folders = (snapshot.folders ?? []).filter((f) => {
    const deletedAt = tombstones.folders[f.id];
    if (!deletedAt) return true;
    const itemTs = f.updated_at || f.created_at || "";
    return itemTs > deletedAt;
  });
  const folderIds = new Set(folders.map((f) => f.id));

  const columns = (snapshot.columns ?? []).filter((c) => {
    if (!folderIds.has(c.folder_id)) return false;
    const deletedAt = tombstones.columns[c.id];
    if (!deletedAt) return true;
    const itemTs = c.updated_at || "";
    return itemTs > deletedAt;
  });
  const columnIds = new Set(columns.map((c) => c.id));

  const tasks = (snapshot.tasks ?? []).filter((t) => {
    if (!folderIds.has(t.folder_id) || !columnIds.has(t.column_id)) return false;
    const deletedAt = tombstones.tasks[t.id];
    if (!deletedAt) return true;
    const itemTs = t.updated_at || t.created_at || "";
    return itemTs > deletedAt;
  });
  const taskIds = new Set(tasks.map((t) => t.id));

  const sessions = (snapshot.sessions ?? []).filter((s) => taskIds.has(s.task_id));

  return {
    ...snapshot,
    folders,
    columns,
    tasks,
    sessions,
  };
}

export function sanitizeSnapshotForLocal(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    folders: snapshot.folders ?? [],
    columns: snapshot.columns ?? [],
    tasks: snapshot.tasks ?? [],
    timetable: snapshot.timetable ?? null,
    sessions: snapshot.sessions ?? [],
    exported_at: snapshot.exported_at || new Date().toISOString(),
  };
}

export function computeWorkspaceSignature(
  snapshot: WorkspaceSnapshot,
  tombstones?: SyncTombstones
): string {
  const byId = <T extends { id: string }>(arr: T[]) =>
    [...arr].sort((a, b) => a.id.localeCompare(b.id));

  const sortRecord = (rec: Record<string, string> | undefined) =>
    Object.entries(rec ?? {}).sort(([a], [b]) => a.localeCompare(b));

  const tomb = tombstones ?? snapshot.deleted ?? emptyTombstones();

  return JSON.stringify({
    folders: byId(snapshot.folders ?? []).map((f) => [
      f.id,
      f.parent_id,
      f.name,
      f.kind,
      f.due_date,
      f.summary,
      f.sort_order,
      f.rev ?? 1,
      f.updated_at ?? "",
    ]),
    columns: byId(snapshot.columns ?? []).map((c) => [
      c.id,
      c.folder_id,
      c.name,
      c.sort_order,
      c.rev ?? 1,
      c.updated_at ?? "",
    ]),
    tasks: byId(snapshot.tasks ?? []).map((t) => [
      t.id,
      t.folder_id,
      t.column_id,
      t.title,
      t.priority,
      t.due_date,
      t.notes,
      t.sort_order,
      t.estimated_minutes,
      t.rev ?? 1,
      t.updated_at ?? "",
    ]),
    timetable: snapshot.timetable
      ? [snapshot.timetable.id, snapshot.timetable.rev, snapshot.timetable.updated_at, snapshot.timetable.data_json]
      : null,
    sessions: byId(snapshot.sessions ?? []).map((s) => [
      s.id,
      s.task_id,
      s.date,
      s.start_time,
      s.end_time,
      s.status,
      s.rev,
      s.updated_at,
    ]),
    deleted: {
      folders: sortRecord(tomb.folders),
      columns: sortRecord(tomb.columns),
      tasks: sortRecord(tomb.tasks),
    },
  });
}

export function getSyncDirty(): boolean {
  return getStorage()?.getItem(SYNC_DIRTY_KEY) === "1";
}

export function setSyncDirty(dirty: boolean): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (dirty) storage.setItem(SYNC_DIRTY_KEY, "1");
    else storage.removeItem(SYNC_DIRTY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getHasLocalEdits(): boolean {
  return getStorage()?.getItem(SYNC_HAS_LOCAL_EDITS_KEY) === "1";
}

export function markHasLocalEdits(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SYNC_HAS_LOCAL_EDITS_KEY, "1");
  } catch {
    // Ignore storage errors
  }
}

import type {
  BoardData,
  Column,
  ExtractionDraft,
  Folder,
  FolderKind,
  FolderNode,
  Priority,
  QueuedBriefItem,
  ScheduledSession,
  Task,
  ThemeMode,
  TimetableRecord,
  TopicProgress,
  UpcomingDeadline,
  WorkspaceSnapshot,
} from "../../types";
import { DEFAULT_TIMETABLE } from "../lapang/bridge";

const DB_NAME = "prism-kanban-db";
const DB_VERSION = 1;

const STORES = [
  "folders",
  "columns",
  "tasks",
  "timetable",
  "sessions",
  "settings",
  "briefQueue",
] as const;

type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: "id" });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
  return dbPromise;
}

async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function getOne<T>(store: StoreName, id: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function putOne<T>(store: StoreName, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteOne(store: StoreName, id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(store: StoreName): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

let seeded = false;

async function ensureSeeded(): Promise<void> {
  if (seeded) return;
  seeded = true;

  const existingTt = await getOne<TimetableRecord>("timetable", "default");
  if (!existingTt) {
    await putOne<TimetableRecord>("timetable", {
      id: "default",
      data_json: JSON.stringify(DEFAULT_TIMETABLE),
      rev: 1,
      updated_at: new Date().toISOString(),
    });
  }

  const existingFolders = await getAll<Folder>("folders");
  if (existingFolders.length > 0) return;

  const now = new Date().toISOString();
  const cDs = await idbCreateFolder({ parentId: null, name: "Data Structures", kind: "course" });
  const cOs = await idbCreateFolder({ parentId: null, name: "Operating Systems", kind: "course" });
  const tTrees = await idbCreateFolder({ parentId: cDs.id, name: "Trees", kind: "topic" });
  const aLab2 = await idbCreateFolder({
    parentId: tTrees.id,
    name: "Lab 2: Binary Search Trees",
    kind: "assignment",
    dueDate: "2026-12-22",
    summary: "Implement balanced BST insertion, deletion, and traversal with unit tests.",
  });
  const cols = (await getAll<Column>("columns"))
    .filter((c) => c.folder_id === aLab2.id)
    .sort((a, b) => a.sort_order - b.sort_order);

  if (cols.length >= 3) {
    await putOne<Task>("tasks", {
      id: uid(),
      folder_id: aLab2.id,
      column_id: cols[0].id,
      title: "Implement insert, search, and delete methods",
      priority: "High",
      due_date: "2026-12-20",
      notes: "Must handle duplicate keys per rubric section 2.",
      source_timestamp: "48:30",
      source_file: "CS201_Lecture_09_Trees.m4a",
      source_quote: "Make sure Lab 2 handles duplicate keys properly before Tuesday.",
      sort_order: 0,
      created_at: now,
      estimated_minutes: 60,
      updated_at: now,
      rev: 1,
      origin_path: null,
      column_name: cols[0].name,
    });
    await putOne<Task>("tasks", {
      id: uid(),
      folder_id: aLab2.id,
      column_id: cols[1].id,
      title: "Implement in-order & level-order traversals",
      priority: "Medium",
      due_date: "2026-12-19",
      notes: "Return array without mutating tree state.",
      source_timestamp: null,
      source_file: null,
      source_quote: null,
      sort_order: 0,
      created_at: now,
      estimated_minutes: 45,
      updated_at: now,
      rev: 1,
      origin_path: null,
      column_name: cols[1].name,
    });
    await putOne<Task>("tasks", {
      id: uid(),
      folder_id: aLab2.id,
      column_id: cols[2].id,
      title: "Clone course repository and verify build",
      priority: "Low",
      due_date: null,
      notes: null,
      source_timestamp: null,
      source_file: null,
      source_quote: null,
      sort_order: 0,
      created_at: now,
      estimated_minutes: 30,
      updated_at: now,
      rev: 1,
      origin_path: null,
      column_name: cols[2].name,
    });
  }

  const tSched = await idbCreateFolder({ parentId: cOs.id, name: "Scheduling", kind: "topic" });
  const aSched = await idbCreateFolder({
    parentId: tSched.id,
    name: "Process Scheduler Sim",
    kind: "assignment",
    dueDate: "2026-12-24",
    summary: "Compare FIFO, SJF, and MLFQ turnaround latency.",
  });
  const schedCols = (await getAll<Column>("columns"))
    .filter((c) => c.folder_id === aSched.id)
    .sort((a, b) => a.sort_order - b.sort_order);
  if (schedCols.length >= 1) {
    await putOne<Task>("tasks", {
      id: uid(),
      folder_id: aSched.id,
      column_id: schedCols[0].id,
      title: "Implement MLFQ priority boost timer",
      priority: "High",
      due_date: "2026-12-23",
      notes: null,
      source_timestamp: null,
      source_file: null,
      source_quote: null,
      sort_order: 0,
      created_at: now,
      estimated_minutes: 60,
      updated_at: now,
      rev: 1,
      origin_path: null,
      column_name: schedCols[0].name,
    });
  }
}

export async function idbGetFolderTree(): Promise<FolderNode[]> {
  await ensureSeeded();
  const [folders, columns, tasks] = await Promise.all([
    getAll<Folder>("folders"),
    getAll<Column>("columns"),
    getAll<Task>("tasks"),
  ]);

  const colMap = new Map(columns.map((c) => [c.id, c]));
  const counts = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    const cur = counts.get(t.folder_id) ?? { total: 0, done: 0 };
    cur.total += 1;
    const cname = colMap.get(t.column_id)?.name ?? t.column_name ?? "";
    if (cname.toLowerCase() === "done") cur.done += 1;
    counts.set(t.folder_id, cur);
  }

  const sorted = [...folders].sort((a, b) => a.sort_order - b.sort_order);
  const childrenMap = new Map<string | null, Folder[]>();
  for (const f of sorted) {
    const arr = childrenMap.get(f.parent_id ?? null) ?? [];
    arr.push(f);
    childrenMap.set(f.parent_id ?? null, arr);
  }

  const buildNode = (f: Folder): FolderNode => {
    const kids = (childrenMap.get(f.id) ?? []).map(buildNode);
    const own = counts.get(f.id) ?? { total: 0, done: 0 };
    let total_tasks = own.total;
    let done_tasks = own.done;
    let active_assignments =
      f.kind === "assignment" && (own.total === 0 || own.done < own.total) ? 1 : 0;
    let next_due_date: string | null =
      f.kind === "assignment" && (own.total === 0 || own.done < own.total)
        ? f.due_date
        : null;

    for (const k of kids) {
      total_tasks += k.total_tasks;
      done_tasks += k.done_tasks;
      active_assignments += k.active_assignments;
      if (k.next_due_date && (!next_due_date || k.next_due_date < next_due_date)) {
        next_due_date = k.next_due_date;
      }
    }

    return {
      ...f,
      total_tasks,
      done_tasks,
      active_assignments,
      next_due_date,
      children: kids,
    };
  };

  return (childrenMap.get(null) ?? []).map(buildNode);
}

export async function idbGetUpcomingDeadlines(): Promise<UpcomingDeadline[]> {
  await ensureSeeded();
  const [folders, columns, tasks] = await Promise.all([
    getAll<Folder>("folders"),
    getAll<Column>("columns"),
    getAll<Task>("tasks"),
  ]);
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const colMap = new Map(columns.map((c) => [c.id, c]));
  const counts = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    const cur = counts.get(t.folder_id) ?? { total: 0, done: 0 };
    cur.total += 1;
    if ((colMap.get(t.column_id)?.name ?? "").toLowerCase() === "done") cur.done += 1;
    counts.set(t.folder_id, cur);
  }

  const out: UpcomingDeadline[] = [];
  for (const f of folders) {
    if (f.kind !== "assignment" || !f.due_date) continue;
    const c = counts.get(f.id) ?? { total: 0, done: 0 };
    if (c.total > 0 && c.done >= c.total) continue;
    let courseName = "Course";
    let curPid = f.parent_id;
    while (curPid) {
      const pf = folderMap.get(curPid);
      if (!pf) break;
      if (pf.kind === "course") {
        courseName = pf.name;
        break;
      }
      curPid = pf.parent_id;
    }
    out.push({
      folder_id: f.id,
      title: f.name,
      course_name: courseName,
      due_date: f.due_date,
      total_tasks: c.total,
      done_tasks: c.done,
    });
  }
  return out.sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6);
}

export async function idbCreateFolder(params: {
  parentId: string | null;
  name: string;
  kind: FolderKind;
  dueDate?: string | null;
  summary?: string | null;
}): Promise<Folder> {
  const trimmed = params.name.trim();
  if (!trimmed) throw new Error("Folder name cannot be empty");
  const all = await getAll<Folder>("folders");
  const maxOrder = all
    .filter((f) => (f.parent_id ?? null) === params.parentId)
    .reduce((m, f) => Math.max(m, f.sort_order), -1);
  const now = new Date().toISOString();
  const folder: Folder = {
    id: uid(),
    parent_id: params.parentId,
    name: trimmed,
    kind: params.kind,
    due_date: params.dueDate ?? null,
    summary: params.summary ?? null,
    sort_order: maxOrder + 1,
    created_at: now,
    updated_at: now,
    rev: 1,
  };
  await putOne("folders", folder);
  if (params.kind === "assignment") {
    for (const [idx, cname] of ["To Do", "Doing", "Done"].entries()) {
      await putOne<Column>("columns", {
        id: uid(),
        folder_id: folder.id,
        name: cname,
        sort_order: idx,
        updated_at: now,
        rev: 1,
      });
    }
  }
  return folder;
}

export async function idbUpdateFolder(params: {
  id: string;
  name?: string;
  parentId?: string | null;
  dueDate?: string | null;
  summary?: string | null;
  sortOrder?: number;
}): Promise<Folder> {
  const existing = await getOne<Folder>("folders", params.id);
  if (!existing) throw new Error("Folder not found");
  const updated: Folder = {
    ...existing,
    name: params.name !== undefined ? params.name.trim() : existing.name,
    parent_id: params.parentId !== undefined ? params.parentId : existing.parent_id,
    due_date: params.dueDate !== undefined ? params.dueDate : existing.due_date,
    summary: params.summary !== undefined ? params.summary : existing.summary,
    sort_order: params.sortOrder !== undefined ? params.sortOrder : existing.sort_order,
    updated_at: new Date().toISOString(),
    rev: (existing.rev ?? 1) + 1,
  };
  await putOne("folders", updated);
  return updated;
}

export async function idbDeleteFolder(id: string): Promise<void> {
  const [folders, columns, tasks] = await Promise.all([
    getAll<Folder>("folders"),
    getAll<Column>("columns"),
    getAll<Task>("tasks"),
  ]);
  const toDelete = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.parent_id && toDelete.has(f.parent_id) && !toDelete.has(f.id)) {
        toDelete.add(f.id);
        changed = true;
      }
    }
  }
  for (const fid of toDelete) await deleteOne("folders", fid);
  for (const c of columns) if (toDelete.has(c.folder_id)) await deleteOne("columns", c.id);
  for (const t of tasks) if (toDelete.has(t.folder_id)) await deleteOne("tasks", t.id);
}

export async function idbGetBoardData(folderId: string, rollup: boolean): Promise<BoardData> {
  await ensureSeeded();
  const [folders, columns, tasks] = await Promise.all([
    getAll<Folder>("folders"),
    getAll<Column>("columns"),
    getAll<Task>("tasks"),
  ]);
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) throw new Error("Folder not found");

  if (!rollup && folder.kind === "assignment") {
    const cols = columns
      .filter((c) => c.folder_id === folderId)
      .sort((a, b) => a.sort_order - b.sort_order);
    const colMap = new Map(cols.map((c) => [c.id, c]));
    const folderTasks = tasks
      .filter((t) => t.folder_id === folderId)
      .map((t) => ({
        ...t,
        estimated_minutes: t.estimated_minutes || 45,
        origin_path: null,
        column_name: colMap.get(t.column_id)?.name ?? t.column_name ?? null,
      }))
      .sort((a, b) => a.sort_order - b.sort_order);
    return {
      folder,
      columns: cols,
      tasks: folderTasks,
      is_rollup: false,
      child_topics: [],
    };
  }

  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const childrenMap = new Map<string, string[]>();
  for (const f of folders) {
    if (f.parent_id) {
      const arr = childrenMap.get(f.parent_id) ?? [];
      arr.push(f.id);
      childrenMap.set(f.parent_id, arr);
    }
  }
  const assignmentIds: string[] = [];
  const queue = [folderId];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const cf = folderMap.get(cur);
    if (cf?.kind === "assignment") assignmentIds.push(cf.id);
    for (const cid of childrenMap.get(cur) ?? []) queue.push(cid);
  }

  const colMap = new Map(columns.map((c) => [c.id, c]));
  const child_topics: TopicProgress[] = [];
  if (folder.kind === "course") {
    for (const tid of childrenMap.get(folder.id) ?? []) {
      const tf = folderMap.get(tid);
      if (!tf) continue;
      const aids = childrenMap.get(tid) ?? [];
      let total = 0;
      let done = 0;
      for (const t of tasks) {
        if (aids.includes(t.folder_id)) {
          total += 1;
          if ((colMap.get(t.column_id)?.name ?? "").toLowerCase() === "done") done += 1;
        }
      }
      child_topics.push({ id: tf.id, name: tf.name, total_tasks: total, done_tasks: done });
    }
  }

  const seenCols = ["To Do", "Doing", "Done"];
  const rollupTasks: Task[] = [];
  for (const aid of assignmentIds) {
    const parts: string[] = [];
    let cur: string | null = aid;
    while (cur && cur !== folderId) {
      const f = folderMap.get(cur);
      if (!f) break;
      parts.unshift(f.name);
      cur = f.parent_id;
    }
    const originPath = parts.join(" › ");
    for (const t of tasks.filter((x) => x.folder_id === aid).sort((a, b) => a.sort_order - b.sort_order)) {
      const cname = colMap.get(t.column_id)?.name ?? t.column_name ?? "To Do";
      if (!seenCols.some((x) => x.toLowerCase() === cname.toLowerCase())) {
        seenCols.push(cname);
      }
      rollupTasks.push({
        ...t,
        estimated_minutes: t.estimated_minutes || 45,
        column_id: `rollup:${cname}`,
        origin_path: originPath,
        column_name: cname,
      });
    }
  }

  return {
    folder,
    columns: seenCols.map((name, idx) => ({
      id: `rollup:${name}`,
      folder_id: folder.id,
      name,
      sort_order: idx,
    })),
    tasks: rollupTasks,
    is_rollup: true,
    child_topics,
  };
}

export async function idbCreateColumn(folderId: string, name: string): Promise<Column> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Column name cannot be empty");
  const cols = (await getAll<Column>("columns")).filter((c) => c.folder_id === folderId);
  const maxOrder = cols.reduce((m, c) => Math.max(m, c.sort_order), -1);
  const now = new Date().toISOString();
  const col: Column = {
    id: uid(),
    folder_id: folderId,
    name: trimmed,
    sort_order: maxOrder + 1,
    updated_at: now,
    rev: 1,
  };
  await putOne("columns", col);
  return col;
}

export async function idbUpdateColumn(id: string, name: string): Promise<Column> {
  const existing = await getOne<Column>("columns", id);
  if (!existing) throw new Error("Column not found");
  const updated: Column = {
    ...existing,
    name: name.trim(),
    updated_at: new Date().toISOString(),
    rev: (existing.rev ?? 1) + 1,
  };
  await putOne("columns", updated);
  return updated;
}

export async function idbDeleteColumn(id: string): Promise<void> {
  const tasks = await getAll<Task>("tasks");
  for (const t of tasks) if (t.column_id === id) await deleteOne("tasks", t.id);
  await deleteOne("columns", id);
}

async function resolveTargetColumnId(folderId: string, targetColId: string): Promise<string> {
  if (!targetColId.startsWith("rollup:")) return targetColId;
  const cname = targetColId.slice("rollup:".length);
  const cols = (await getAll<Column>("columns")).filter((c) => c.folder_id === folderId);
  const match = cols.find((c) => c.name.toLowerCase() === cname.toLowerCase());
  if (match) return match.id;
  const created = await idbCreateColumn(folderId, cname);
  return created.id;
}

export async function idbCreateTask(params: {
  folderId: string;
  columnId: string;
  title: string;
  priority?: Priority;
  dueDate?: string | null;
  notes?: string | null;
  estimatedMinutes?: number;
}): Promise<Task> {
  const trimmed = params.title.trim();
  if (!trimmed) throw new Error("Task title cannot be empty");
  const [tasks, cols] = await Promise.all([getAll<Task>("tasks"), getAll<Column>("columns")]);
  const maxOrder = tasks
    .filter((t) => t.column_id === params.columnId)
    .reduce((m, t) => Math.max(m, t.sort_order), -1);
  const now = new Date().toISOString();
  const col = cols.find((c) => c.id === params.columnId);
  const task: Task = {
    id: uid(),
    folder_id: params.folderId,
    column_id: params.columnId,
    title: trimmed,
    priority: params.priority ?? "Medium",
    due_date: params.dueDate ?? null,
    notes: params.notes ?? null,
    source_timestamp: null,
    source_file: null,
    source_quote: null,
    sort_order: maxOrder + 1,
    created_at: now,
    estimated_minutes: Math.max(15, params.estimatedMinutes ?? 45),
    updated_at: now,
    rev: 1,
    origin_path: null,
    column_name: col?.name ?? null,
  };
  await putOne("tasks", task);
  return task;
}

export async function idbUpdateTask(params: {
  id: string;
  title?: string;
  priority?: Priority;
  dueDate?: string | null;
  notes?: string | null;
  columnId?: string;
  estimatedMinutes?: number;
}): Promise<Task> {
  const existing = await getOne<Task>("tasks", params.id);
  if (!existing) throw new Error("Task not found");
  const resolvedColId = params.columnId
    ? await resolveTargetColumnId(existing.folder_id, params.columnId)
    : existing.column_id;
  const col = await getOne<Column>("columns", resolvedColId);
  const updated: Task = {
    ...existing,
    title: params.title !== undefined ? params.title.trim() : existing.title,
    priority: params.priority ?? existing.priority,
    due_date: params.dueDate !== undefined ? params.dueDate : existing.due_date,
    notes: params.notes !== undefined ? params.notes : existing.notes,
    column_id: resolvedColId,
    column_name: col?.name ?? existing.column_name,
    estimated_minutes:
      params.estimatedMinutes !== undefined
        ? Math.max(15, params.estimatedMinutes)
        : existing.estimated_minutes || 45,
    updated_at: new Date().toISOString(),
    rev: (existing.rev ?? 1) + 1,
  };
  await putOne("tasks", updated);
  return updated;
}

export async function idbMoveTask(
  taskId: string,
  targetColumnId: string,
  newSortOrder: number
): Promise<void> {
  const task = await getOne<Task>("tasks", taskId);
  if (!task) throw new Error("Task not found");
  const resolvedColId = await resolveTargetColumnId(task.folder_id, targetColumnId);
  const col = await getOne<Column>("columns", resolvedColId);
  const allTasks = await getAll<Task>("tasks");
  const now = new Date().toISOString();

  const targetList = allTasks
    .filter((t) => t.column_id === resolvedColId && t.id !== taskId)
    .sort((a, b) => a.sort_order - b.sort_order);
  const idx = Math.max(0, Math.min(targetList.length, newSortOrder));
  const moved: Task = {
    ...task,
    column_id: resolvedColId,
    column_name: col?.name ?? task.column_name,
    updated_at: now,
    rev: (task.rev ?? 1) + 1,
  };
  targetList.splice(idx, 0, moved);
  for (const [i, t] of targetList.entries()) {
    await putOne("tasks", { ...t, sort_order: i });
  }
}

export async function idbDeleteTask(id: string): Promise<void> {
  await deleteOne("tasks", id);
  const sessions = await getAll<ScheduledSession>("sessions");
  for (const s of sessions) {
    if (s.task_id === id) await deleteOne("sessions", s.id);
  }
}

export async function idbCommitExtractedBrief(drafts: ExtractionDraft[]): Promise<string[]> {
  const folders = await getAll<Folder>("folders");
  const now = new Date().toISOString();
  const createdIds: string[] = [];

  for (const draft of drafts) {
    let courseId = draft.matched_course_id || "";
    if (!courseId) {
      const existingCourse = folders.find(
        (f) => !f.parent_id && f.kind === "course" && f.name.toLowerCase() === draft.course_name.trim().toLowerCase()
      );
      if (existingCourse) {
        courseId = existingCourse.id;
      } else {
        const c = await idbCreateFolder({
          parentId: null,
          name: draft.course_name.trim() || "General",
          kind: "course",
        });
        folders.push(c);
        courseId = c.id;
      }
    }

    let topicId = draft.matched_topic_id || "";
    if (!topicId) {
      const existingTopic = folders.find(
        (f) => f.parent_id === courseId && f.kind === "topic" && f.name.toLowerCase() === draft.topic_name.trim().toLowerCase()
      );
      if (existingTopic) {
        topicId = existingTopic.id;
      } else {
        const t = await idbCreateFolder({
          parentId: courseId,
          name: draft.topic_name.trim() || "General",
          kind: "topic",
        });
        folders.push(t);
        topicId = t.id;
      }
    }

    const assign = await idbCreateFolder({
      parentId: topicId,
      name: draft.assignment.title.trim() || "New Assignment",
      kind: "assignment",
      dueDate: draft.assignment.due_date,
      summary: draft.assignment.summary,
    });
    const cols = (await getAll<Column>("columns")).filter((c) => c.folder_id === assign.id);
    const colByName = new Map(cols.map((c) => [c.name.toLowerCase(), c]));
    const defaultCol = colByName.get("to do") ?? cols[0];

    for (const [idx, t] of draft.tasks.entries()) {
      const targetCol = colByName.get((t.status || "to do").toLowerCase()) ?? defaultCol;
      await putOne<Task>("tasks", {
        id: uid(),
        folder_id: assign.id,
        column_id: targetCol.id,
        title: t.title.trim(),
        priority: t.priority === "High" || t.priority === "Low" ? t.priority : "Medium",
        due_date: t.due_date,
        notes: t.notes,
        source_timestamp: t.source_timestamp,
        source_file: draft.source_file,
        source_quote: t.source_quote,
        sort_order: idx,
        created_at: now,
        estimated_minutes: 45,
        updated_at: now,
        rev: 1,
        origin_path: null,
        column_name: targetCol.name,
      });
    }
    createdIds.push(assign.id);
  }
  return createdIds;
}

export async function idbGetAllTasksForScheduling(): Promise<Task[]> {
  await ensureSeeded();
  const [tasks, cols] = await Promise.all([getAll<Task>("tasks"), getAll<Column>("columns")]);
  const colMap = new Map(cols.map((c) => [c.id, c]));
  return tasks
    .map((t) => ({
      ...t,
      estimated_minutes: t.estimated_minutes || 45,
      column_name: colMap.get(t.column_id)?.name ?? t.column_name ?? "To Do",
    }))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function idbGetTimetable(): Promise<TimetableRecord | null> {
  await ensureSeeded();
  return (await getOne<TimetableRecord>("timetable", "default")) ?? null;
}

export async function idbSaveTimetable(dataJson: string): Promise<TimetableRecord> {
  const existing = await getOne<TimetableRecord>("timetable", "default");
  const next: TimetableRecord = {
    id: "default",
    data_json: dataJson,
    rev: (existing?.rev ?? 0) + 1,
    updated_at: new Date().toISOString(),
  };
  await putOne("timetable", next);
  return next;
}

export async function idbGetScheduledSessions(): Promise<ScheduledSession[]> {
  await ensureSeeded();
  const list = await getAll<ScheduledSession>("sessions");
  return list.sort((a, b) =>
    a.date === b.date ? a.start_time.localeCompare(b.start_time) : a.date.localeCompare(b.date)
  );
}

export async function idbReplaceScheduledSessions(
  sessions: ScheduledSession[]
): Promise<ScheduledSession[]> {
  await clearStore("sessions");
  for (const s of sessions) {
    await putOne("sessions", s);
  }
  return idbGetScheduledSessions();
}

export async function idbUpdateSessionStatus(
  id: string,
  status: ScheduledSession["status"]
): Promise<void> {
  const existing = await getOne<ScheduledSession>("sessions", id);
  if (!existing) return;
  await putOne("sessions", {
    ...existing,
    status,
    updated_at: new Date().toISOString(),
    rev: (existing.rev ?? 1) + 1,
  });
}

export async function idbExportWorkspaceJson(): Promise<WorkspaceSnapshot> {
  await ensureSeeded();
  const [folders, columns, tasks, timetable, sessions] = await Promise.all([
    getAll<Folder>("folders"),
    getAll<Column>("columns"),
    idbGetAllTasksForScheduling(),
    idbGetTimetable(),
    idbGetScheduledSessions(),
  ]);
  return {
    folders,
    columns,
    tasks,
    timetable,
    sessions,
    exported_at: new Date().toISOString(),
  };
}

export async function idbImportWorkspaceJson(snapshot: WorkspaceSnapshot): Promise<void> {
  for (const f of snapshot.folders) {
    const cur = await getOne<Folder>("folders", f.id);
    const shouldWrite =
      !cur ||
      (f.rev ?? 1) > (cur.rev ?? 1) ||
      ((f.rev ?? 1) === (cur.rev ?? 1) && (f.updated_at ?? "") > (cur.updated_at ?? ""));
    if (shouldWrite) await putOne("folders", f);
  }
  for (const c of snapshot.columns) {
    const cur = await getOne<Column>("columns", c.id);
    const shouldWrite =
      !cur ||
      (c.rev ?? 1) > (cur.rev ?? 1) ||
      ((c.rev ?? 1) === (cur.rev ?? 1) && (c.updated_at ?? "") > (cur.updated_at ?? ""));
    if (shouldWrite) await putOne("columns", c);
  }
  for (const t of snapshot.tasks) {
    const cur = await getOne<Task>("tasks", t.id);
    const shouldWrite =
      !cur ||
      (t.rev ?? 1) > (cur.rev ?? 1) ||
      ((t.rev ?? 1) === (cur.rev ?? 1) && (t.updated_at ?? "") > (cur.updated_at ?? ""));
    if (shouldWrite) {
      await putOne("tasks", { ...t, estimated_minutes: t.estimated_minutes || 45 });
    }
  }
  if (snapshot.timetable) {
    const cur = await getOne<TimetableRecord>("timetable", snapshot.timetable.id);
    const shouldWrite =
      !cur ||
      snapshot.timetable.rev > cur.rev ||
      (snapshot.timetable.rev === cur.rev && snapshot.timetable.updated_at > cur.updated_at);
    if (shouldWrite) await putOne("timetable", snapshot.timetable);
  }
  for (const s of snapshot.sessions) {
    await putOne("sessions", s);
  }
}

export async function idbGetTheme(): Promise<ThemeMode | null> {
  const row = await getOne<{ id: string; value: ThemeMode }>("settings", "theme");
  return row?.value ?? null;
}

export async function idbSaveTheme(theme: ThemeMode): Promise<void> {
  await putOne("settings", { id: "theme", value: theme });
}

export async function idbEnqueueOfflineBrief(item: Omit<QueuedBriefItem, "id" | "createdAt">): Promise<QueuedBriefItem> {
  const entry: QueuedBriefItem = {
    ...item,
    id: uid(),
    createdAt: new Date().toISOString(),
  };
  await putOne("briefQueue", entry);
  return entry;
}

export async function idbListOfflineBriefs(): Promise<QueuedBriefItem[]> {
  const items = await getAll<QueuedBriefItem>("briefQueue");
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function idbRemoveOfflineBrief(id: string): Promise<void> {
  await deleteOne("briefQueue", id);
}

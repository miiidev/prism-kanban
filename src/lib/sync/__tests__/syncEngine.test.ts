import { describe, expect, it, vi } from "vitest";
import { onWorkspaceMutated, runWithoutSyncNotification } from "../../../api/client";
import type { WorkspaceSnapshot } from "../../../types";
import {
  computeWorkspaceSignature,
  filterSnapshotByTombstones,
  mergeTombstones,
  pruneTombstones,
  sanitizeSnapshotForLocal,
} from "../tombstones";

function makeSnapshot(overrides: Partial<WorkspaceSnapshot> = {}): WorkspaceSnapshot {
  return {
    folders: [
      {
        id: "f1",
        parent_id: null,
        name: "CS201",
        kind: "course",
        due_date: null,
        summary: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        rev: 1,
      },
    ],
    columns: [
      {
        id: "c1",
        folder_id: "f1",
        name: "To Do",
        sort_order: 0,
        updated_at: "2026-12-01T00:00:00.000Z",
        rev: 1,
      },
    ],
    tasks: [
      {
        id: "t1",
        folder_id: "f1",
        column_id: "c1",
        title: "Read chapter 1",
        priority: "Medium",
        due_date: null,
        notes: null,
        source_timestamp: null,
        source_file: null,
        source_quote: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00.000Z",
        estimated_minutes: 45,
        updated_at: "2026-12-01T00:00:00.000Z",
        rev: 1,
        origin_path: null,
        column_name: "To Do",
      },
      {
        id: "t2",
        folder_id: "f1",
        column_id: "c1",
        title: "Write lab report",
        priority: "High",
        due_date: null,
        notes: null,
        source_timestamp: null,
        source_file: null,
        source_quote: null,
        sort_order: 1,
        created_at: "2026-12-01T00:00:00.000Z",
        estimated_minutes: 60,
        updated_at: "2026-12-10T00:00:00.000Z",
        rev: 2,
        origin_path: null,
        column_name: "To Do",
      },
    ],
    timetable: null,
    sessions: [
      {
        id: "s1",
        task_id: "t1",
        date: "2026-12-18",
        start_time: "14:00",
        end_time: "14:45",
        status: "planned",
        updated_at: "2026-12-18T00:00:00.000Z",
        rev: 1,
      },
      {
        id: "s2",
        task_id: "t2",
        date: "2026-12-18",
        start_time: "15:00",
        end_time: "16:00",
        status: "planned",
        updated_at: "2026-12-18T00:00:00.000Z",
        rev: 1,
      },
    ],
    exported_at: "2026-12-18T00:00:00.000Z",
    ...overrides,
  };
}

describe("sync tombstones & workspace signature", () => {
  it("merges tombstones keeping latest timestamps and prunes entries older than 30 days", () => {
    const nowMs = Date.parse("2026-12-18T00:00:00.000Z");
    const merged = mergeTombstones(
      {
        tasks: {
          t_old: "2026-10-01T00:00:00.000Z",
          t1: "2026-12-10T00:00:00.000Z",
        },
      },
      {
        tasks: {
          t1: "2026-12-15T00:00:00.000Z",
          t2: "2026-12-12T00:00:00.000Z",
        },
      },
      30,
      nowMs
    );

    expect(merged.tasks.t_old).toBeUndefined();
    expect(merged.tasks.t1).toBe("2026-12-15T00:00:00.000Z");
    expect(merged.tasks.t2).toBe("2026-12-12T00:00:00.000Z");

    const pruned = pruneTombstones(merged, 5, nowMs);
    expect(pruned.tasks.t2).toBeUndefined();
    expect(pruned.tasks.t1).toBe("2026-12-15T00:00:00.000Z");
  });

  it("filters deleted tasks and orphan sessions while keeping newer updates", () => {
    const snap = makeSnapshot();
    const filtered = filterSnapshotByTombstones(snap, {
      folders: {},
      columns: {},
      tasks: {
        t1: "2026-12-05T00:00:00.000Z",
        t2: "2026-12-05T00:00:00.000Z",
      },
    });

    expect(filtered.tasks.map((t) => t.id)).toEqual(["t2"]);
    expect(filtered.sessions.map((s) => s.id)).toEqual(["s2"]);
  });

  it("sanitizes snapshot for local storage by stripping sync metadata", () => {
    const snap = makeSnapshot({
      deleted: { folders: {}, columns: {}, tasks: { t1: "2026-12-18T00:00:00.000Z" } },
      updated_by: "client-123",
    });
    const clean = sanitizeSnapshotForLocal(snap);
    expect("deleted" in clean).toBe(false);
    expect("updated_by" in clean).toBe(false);
    expect(Object.keys(clean).sort()).toEqual([
      "columns",
      "exported_at",
      "folders",
      "sessions",
      "tasks",
      "timetable",
    ]);
  });

  it("computes order-independent workspace signatures ignoring exported_at and updated_by", () => {
    const a = makeSnapshot({ exported_at: "2026-12-18T01:00:00.000Z", updated_by: "dev-a" });
    const b = makeSnapshot({
      tasks: [...a.tasks].reverse(),
      sessions: [...a.sessions].reverse(),
      exported_at: "2026-12-18T02:00:00.000Z",
      updated_by: "dev-b",
    });
    expect(computeWorkspaceSignature(a)).toBe(computeWorkspaceSignature(b));

    const c = makeSnapshot({
      tasks: a.tasks.map((t) => (t.id === "t1" ? { ...t, title: "Updated" } : t)),
    });
    expect(computeWorkspaceSignature(a)).not.toBe(computeWorkspaceSignature(c));
  });

  it("suppresses workspace mutation notifications during runWithoutSyncNotification", async () => {
    const listener = vi.fn();
    const unsub = onWorkspaceMutated(listener);
    try {
      await runWithoutSyncNotification(async () => {
        expect(listener).not.toHaveBeenCalled();
      });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      unsub();
    }
  });
});

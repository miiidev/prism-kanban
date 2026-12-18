import { useState } from "react";
import { FolderOpen, Layers, Plus } from "lucide-react";
import type { FolderKind, FolderNode, UpcomingDeadline } from "../types";

interface FolderGridViewProps {
  activeFolder: FolderNode | null;
  items: FolderNode[];
  deadlines: UpcomingDeadline[];
  onSelectFolder: (folderId: string) => void;
  onCreateFolder: (parentId: string | null, name: string, kind: FolderKind) => Promise<void>;
  onOpenRollup?: () => void;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] ?? parts[1]} ${d}`;
}

export function FolderGridView({
  activeFolder,
  items,
  deadlines,
  onSelectFolder,
  onCreateFolder,
  onOpenRollup,
}: FolderGridViewProps) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const childKind: FolderKind = !activeFolder
    ? "course"
    : activeFolder.kind === "course"
    ? "topic"
    : "assignment";

  const labelPlural =
    childKind === "course" ? "Courses" : childKind === "topic" ? "Topics" : "Assignments";
  const labelSingular =
    childKind === "course" ? "Course" : childKind === "topic" ? "Topic" : "Assignment";

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await onCreateFolder(activeFolder?.id ?? null, newName.trim(), childKind);
    setNewName("");
    setCreating(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      {/* Upcoming Deadlines Strip (Root View) */}
      {!activeFolder && deadlines.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
            Upcoming Deadlines
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {deadlines.slice(0, 4).map((dl, idx) => {
              const dotColor =
                idx === 0
                  ? "var(--color-status-medium-dot)"
                  : idx === 1
                  ? "var(--color-accent-primary)"
                  : "var(--color-status-low-dot)";
              return (
                <button
                  key={dl.folder_id}
                  type="button"
                  onClick={() => onSelectFolder(dl.folder_id)}
                  className="text-left p-3 rounded-lg border transition-colors hover:brightness-110"
                  style={{
                    backgroundColor: "var(--color-bg-surface)",
                    borderColor: "var(--color-border-subtle)",
                  }}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: dotColor }}
                    />
                    <span
                      className="text-[13px] font-medium truncate flex-1"
                      style={{ color: "var(--color-text-primary)" }}
                    >
                      {dl.title}
                    </span>
                    <span
                      className="text-[11px] font-mono shrink-0"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      {dl.done_tasks}/{dl.total_tasks}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono truncate" style={{ color: "var(--color-text-muted)" }}>
                    {dl.course_name} · Due {formatShortDate(dl.due_date)}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Folder Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
            {activeFolder ? `${activeFolder.name} / ${labelPlural} (${items.length})` : `Courses (${items.length})`}
          </h1>

          <div className="flex items-center gap-2">
            {activeFolder && onOpenRollup && (
              <button
                type="button"
                onClick={onOpenRollup}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-default)",
                  color: "var(--color-text-primary)",
                }}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Open Roll-Up Board</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--color-accent-primary)",
                color: "var(--color-text-on-accent)",
              }}
            >
              + New {labelSingular}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const pct =
              item.total_tasks > 0 ? Math.round((item.done_tasks / item.total_tasks) * 100) : 0;
            const isComplete = item.total_tasks > 0 && item.done_tasks === item.total_tasks;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectFolder(item.id)}
                className="card-interactive pressable text-left p-4 rounded-lg border flex flex-col gap-3 hover:border-[var(--color-border-strong)]"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderOpen
                      className="w-4 h-4 shrink-0"
                      style={{ color: "var(--color-accent-text)" }}
                    />
                    <span
                      className="text-sm font-semibold truncate"
                      style={{ color: "var(--color-text-primary)" }}
                    >
                      {item.name}
                    </span>
                  </div>
                  {item.kind !== "assignment" ? (
                    <span
                      className="text-[11px] font-mono shrink-0"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      {item.active_assignments} active
                    </span>
                  ) : item.due_date ? (
                    <span
                      className="text-[11px] font-mono shrink-0"
                      style={{ color: "var(--color-text-secondary)" }}
                    >
                      Due {formatShortDate(item.due_date)}
                    </span>
                  ) : null}
                </div>

                <div
                  className="w-full h-1 rounded-full overflow-hidden"
                  style={{ backgroundColor: "var(--color-bg-elevated)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: isComplete
                        ? "var(--color-status-low-dot)"
                        : "var(--color-accent-primary)",
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span style={{ color: "var(--color-text-secondary)" }}>
                    {item.done_tasks}/{item.total_tasks} done · {pct}%
                  </span>
                  <span style={{ color: "var(--color-text-muted)" }}>
                    {isComplete
                      ? "All caught up"
                      : item.next_due_date
                      ? `Next: ${formatShortDate(item.next_due_date)}`
                      : ""}
                  </span>
                </div>
              </button>
            );
          })}

          {/* Inline Create / Add Slot */}
          {creating ? (
            <div
              className="p-4 rounded-lg border flex flex-col justify-center gap-2"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-accent)",
              }}
            >
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCreate();
                  if (e.key === "Escape") {
                    setCreating(false);
                    setNewName("");
                  }
                }}
                placeholder={`${labelSingular} name...`}
                className="w-full px-2.5 py-1.5 text-xs rounded border outline-none"
                style={{
                  backgroundColor: "var(--color-bg-chrome)",
                  borderColor: "var(--color-border-default)",
                  color: "var(--color-text-primary)",
                }}
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="px-2.5 py-1 text-xs"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreate}
                  className="px-2.5 py-1 rounded text-xs font-medium"
                  style={{
                    backgroundColor: "var(--color-accent-primary)",
                    color: "var(--color-text-on-accent)",
                  }}
                >
                  Create
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="p-4 rounded-lg border border-dashed flex flex-col items-center justify-center gap-1.5 min-h-[106px] transition-colors hover:border-[var(--color-border-strong)]"
              style={{
                borderColor: "var(--color-border-default)",
                color: "var(--color-text-muted)",
              }}
            >
              <Plus className="w-4 h-4" />
              <span className="text-xs font-medium">Add {labelSingular}</span>
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

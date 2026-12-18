import { useEffect, useState } from "react";
import { AudioWaveform, Clock, Play, X } from "lucide-react";
import { useAnimatedPresence, useModalPresence } from "../lib/useAnimatedPresence";
import type { Column, Priority, Task } from "../types";

interface TaskDetailDrawerProps {
  task: Task | null;
  columns: Column[];
  assignmentName: string;
  onClose: () => void;
  onSave: (params: {
    id: string;
    title: string;
    priority: Priority;
    dueDate: string | null;
    notes: string | null;
    columnId: string;
    estimatedMinutes: number;
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onStartFocus?: (task: Task) => void;
}

const EST_MINUTE_CHIPS = [15, 30, 45, 60, 90, 120] as const;

export function TaskDetailDrawer({
  task,
  columns,
  assignmentName,
  onClose,
  onSave,
  onDelete,
  onStartFocus,
}: TaskDetailDrawerProps) {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("Medium");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [columnId, setColumnId] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState(45);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { mounted, closing, presentValue: activeTask } = useAnimatedPresence(task, 170);
  const confirmPresence = useModalPresence(confirmDelete, 140);

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setPriority(task.priority);
      setDueDate(task.due_date ?? "");
      setNotes(task.notes ?? "");
      setColumnId(task.column_id);
      setEstimatedMinutes(task.estimated_minutes || 45);
      setConfirmDelete(false);
    }
  }, [task]);

  if (!mounted || !activeTask) return null;

  const endTimeLabel = new Date(Date.now() + estimatedMinutes * 60_000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  const handleSave = async () => {
    if (!title.trim()) return;
    await onSave({
      id: activeTask.id,
      title: title.trim(),
      priority,
      dueDate: dueDate.trim() || null,
      notes: notes.trim() || null,
      columnId,
      estimatedMinutes,
    });
    onClose();
  };

  return (
    <div className={`fixed inset-0 top-0 md:top-11 z-40 flex items-end md:items-stretch md:justify-end ${closing ? "pointer-events-none" : ""}`}>
      <div
        className={`${closing ? "anim-backdrop-out" : "anim-backdrop"} fixed inset-0 md:static md:flex-1 h-full`}
        style={{ backgroundColor: "rgba(5, 7, 10, 0.45)" }}
        onClick={onClose}
      />

      <aside
        className={`${closing ? "anim-drawer-right-out" : "anim-drawer-right"} relative z-10 w-full md:w-[400px] max-h-[88dvh] md:max-h-none md:h-full flex flex-col rounded-t-[24px] md:rounded-none border-t md:border-t-0 md:border-l shadow-overlay p-5 md:p-6 gap-4 overflow-y-auto`}
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-default)",
        }}
      >
        <div className="flex justify-center md:hidden -mt-1">
          <div className="w-9 h-1 rounded-full bg-line-strong" />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>
            Task Details
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:brightness-125"
            style={{ color: "var(--color-text-muted)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          rows={2}
          className="w-full text-lg font-semibold bg-transparent resize-none outline-none border-b pb-2"
          style={{
            borderColor: "var(--color-border-subtle)",
            color: "var(--color-text-primary)",
          }}
        />

        {/* 2x2 Metadata Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div
            className="p-2 rounded-md border"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
              Status
            </div>
            <select
              value={columnId}
              onChange={(e) => setColumnId(e.target.value)}
              className="w-full text-xs font-medium bg-transparent outline-none"
              style={{ color: "var(--color-text-primary)" }}
            >
              {columns.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  style={{ backgroundColor: "var(--color-bg-surface)" }}
                >
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div
            className="p-2 rounded-md border"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
              Priority
            </div>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="w-full text-xs font-medium bg-transparent outline-none"
              style={{ color: "var(--color-text-primary)" }}
            >
              <option value="High" style={{ backgroundColor: "var(--color-bg-surface)" }}>
                High
              </option>
              <option value="Medium" style={{ backgroundColor: "var(--color-bg-surface)" }}>
                Medium
              </option>
              <option value="Low" style={{ backgroundColor: "var(--color-bg-surface)" }}>
                Low
              </option>
            </select>
          </div>

          <div
            className="p-2 rounded-md border"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
              Due Date
            </div>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full text-xs font-medium bg-transparent outline-none"
              style={{ color: "var(--color-text-primary)" }}
            />
          </div>

          <div
            className="p-2 rounded-md border"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
              Assignment
            </div>
            <div className="text-xs font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
              {activeTask.origin_path || assignmentName}
            </div>
          </div>
        </div>

        {/* Estimated Time Chips + Parkinson Timebox Cue */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
              <Clock className="w-3.5 h-3.5" />
              <span>Estimated Study Time</span>
            </div>
            <span className="px-2 py-0.5 rounded-md bg-teal-soft font-mono text-[10px] font-bold text-teal-dark">
              Ends at {endTimeLabel}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EST_MINUTE_CHIPS.map((m) => {
              const active = estimatedMinutes === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setEstimatedMinutes(m)}
                  className="px-2.5 py-1 rounded-md border text-xs font-mono transition-colors"
                  style={{
                    backgroundColor: active ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
                    borderColor: active ? "var(--color-border-accent)" : "var(--color-border-subtle)",
                    color: active ? "var(--color-accent-text)" : "var(--color-text-secondary)",
                  }}
                >
                  {m}m
                </button>
              );
            })}
          </div>
        </div>

        {/* Lecture Audio Source Card */}
        {(activeTask.source_timestamp || activeTask.source_quote) && (
          <div
            className="p-3 rounded-lg space-y-1.5"
            style={{ backgroundColor: "var(--color-status-audio-bg)" }}
          >
            <div
              className="flex items-center gap-1.5 text-[11px] font-mono"
              style={{ color: "var(--color-status-audio-text)" }}
            >
              <AudioWaveform className="w-3.5 h-3.5" />
              <span>
                {activeTask.source_file || "Lecture Audio"}
                {activeTask.source_timestamp ? ` · ${activeTask.source_timestamp}` : ""}
              </span>
            </div>
            {activeTask.source_quote && (
              <p className="text-xs leading-relaxed" style={{ color: "var(--color-text-primary)" }}>
                “{activeTask.source_quote}”
              </p>
            )}
          </div>
        )}

        {/* Notes */}
        <div className="flex-1 flex flex-col gap-1.5 min-h-[160px]">
          <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
            Notes & Rubric Constraints
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add rubric constraints, file names, or details..."
            className="flex-1 w-full p-3 rounded-lg border text-[13px] leading-relaxed resize-none outline-none"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-primary)",
            }}
          />
        </div>

        {/* 2-Step Inline Safe Delete Confirmation */}
        {confirmPresence.mounted && (
          <div
            className={`${confirmPresence.closing ? "anim-popover-out pointer-events-none" : "anim-popover"} p-3 rounded-xl bg-danger-bg border border-danger-border flex items-center justify-between gap-2`}
          >
            <span className="text-xs font-semibold text-danger-ink">Delete this task?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-1 rounded-lg border border-line bg-surface text-xs font-medium text-ink-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDelete(activeTask.id);
                  onClose();
                }}
                className="px-2.5 py-1 rounded-lg bg-danger text-white text-xs font-bold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="text-xs font-medium hover:underline"
            style={{ color: "var(--color-status-high-text)" }}
          >
            Delete task
          </button>

          <div className="flex items-center gap-2">
            {onStartFocus && (
              <button
                type="button"
                onClick={() => {
                  onStartFocus({ ...activeTask, estimated_minutes: estimatedMinutes });
                  onClose();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors"
                style={{
                  backgroundColor: "var(--color-accent-subtle)",
                  borderColor: "var(--color-border-accent)",
                  color: "var(--color-accent-text)",
                }}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Focus</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--color-accent-primary)",
                color: "var(--color-text-on-accent)",
              }}
            >
              Save changes
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

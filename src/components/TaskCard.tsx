import { useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AudioWaveform, Calendar, CheckCircle2, Circle, FileText, Play } from "lucide-react";
import type { Priority, Task } from "../types";

interface TaskCardProps {
  task: Task;
  isDone: boolean;
  showOrigin?: boolean;
  onSelect: (task: Task) => void;
  onToggleDone: (task: Task) => void;
  onCyclePriority: (task: Task) => void;
  onRename: (task: Task, newTitle: string) => void;
  onStartFocus?: (task: Task) => void;
}

function formatShortDate(iso: string | null): string | null {
  if (!iso) return null;
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] ?? parts[1]} ${d}`;
}

function priorityColors(priority: Priority) {
  if (priority === "High") {
    return {
      bg: "var(--color-status-high-bg)",
      dot: "var(--color-status-high-dot)",
      text: "var(--color-status-high-text)",
    };
  }
  if (priority === "Low") {
    return {
      bg: "var(--color-status-low-bg)",
      dot: "var(--color-status-low-dot)",
      text: "var(--color-status-low-text)",
    };
  }
  return {
    bg: "var(--color-status-medium-bg)",
    dot: "var(--color-status-medium-dot)",
    text: "var(--color-status-medium-text)",
  };
}

export function TaskCard({
  task,
  isDone,
  showOrigin = false,
  onSelect,
  onToggleDone,
  onCyclePriority,
  onRename,
  onStartFocus,
}: TaskCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: "task", task },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : 1,
  };

  const pCol = priorityColors(task.priority);
  const dueStr = formatShortDate(task.due_date);

  const commitRename = () => {
    setEditing(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== task.title) {
      onRename(task, trimmed);
    } else {
      setDraftTitle(task.title);
    }
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="space-y-1">
      {showOrigin && task.origin_path && (
        <div
          className="text-[11px] font-mono truncate px-0.5"
          style={{ color: "var(--color-accent-text)" }}
        >
          {task.origin_path}
        </div>
      )}

      <div
        onClick={() => {
          if (!editing) onSelect(task);
        }}
        className="p-3 rounded-lg border cursor-pointer transition-colors hover:border-[var(--color-border-strong)]"
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        {/* Top Row */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleDone(task);
            }}
            className="mt-0.5 shrink-0 transition-transform hover:scale-110"
            title={isDone ? "Move to To Do" : "Mark Done"}
          >
            {isDone ? (
              <CheckCircle2 className="w-4 h-4" style={{ color: "var(--color-status-low-text)" }} />
            ) : (
              <Circle className="w-4 h-4" style={{ color: "var(--color-text-muted)" }} />
            )}
          </button>

          {editing ? (
            <input
              autoFocus
              value={draftTitle}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setDraftTitle(task.title);
                  setEditing(false);
                }
              }}
              className="flex-1 text-[13px] font-medium bg-transparent border-b outline-none"
              style={{
                borderColor: "var(--color-border-accent)",
                color: "var(--color-text-primary)",
              }}
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setDraftTitle(task.title);
                setEditing(true);
              }}
              className="flex-1 text-[13px] font-medium leading-[18px] break-words"
              style={{
                color: isDone ? "var(--color-text-muted)" : "var(--color-text-primary)",
              }}
            >
              {task.title}
            </span>
          )}
        </div>

        {/* Metadata Row */}
        <div className="flex items-center flex-wrap gap-2 mt-2.5">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onCyclePriority(task);
            }}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: pCol.bg, color: pCol.text }}
            title="Click to cycle priority"
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: pCol.dot }} />
            <span>{task.priority}</span>
          </button>

          {dueStr && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-mono"
              style={{ color: "var(--color-text-secondary)" }}
            >
              <Calendar className="w-3 h-3" style={{ color: "var(--color-text-muted)" }} />
              {dueStr}
            </span>
          )}

          {task.source_timestamp && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-mono"
              style={{
                backgroundColor: "var(--color-status-audio-bg)",
                color: "var(--color-status-audio-text)",
              }}
            >
              <AudioWaveform className="w-3 h-3" />
              {task.source_timestamp}
            </span>
          )}

          {task.notes && (
            <FileText className="w-3 h-3" style={{ color: "var(--color-text-muted)" }} />
          )}

          <span
            className="ml-auto text-[11px] font-mono"
            style={{ color: "var(--color-text-muted)" }}
          >
            {task.estimated_minutes || 45}m
          </span>

          {onStartFocus && !isDone && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onStartFocus(task);
              }}
              className="p-1 rounded transition-colors hover:brightness-110"
              style={{
                backgroundColor: "var(--color-accent-subtle)",
                color: "var(--color-accent-text)",
              }}
              title="Start Focus session"
            >
              <Play className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

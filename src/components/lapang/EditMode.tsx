import { useEffect, useState } from "react";
import { Check, Move, Pencil } from "lucide-react";

/**
 * Schedule blocks are locked by default so scrolling on a phone can never
 * move a class or session. Dragging is only enabled inside an explicit
 * edit mode. Esc leaves edit mode.
 */
export function useScheduleEditMode() {
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!isEditing) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setIsEditing(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isEditing]);

  return {
    isEditing,
    toggleEditing: () => setIsEditing((v) => !v),
    stopEditing: () => setIsEditing(false),
  };
}

export function EditScheduleButton({
  isEditing,
  onToggle,
  size = "md",
}: {
  isEditing: boolean;
  onToggle: () => void;
  size?: "sm" | "md";
}) {
  const sizing =
    size === "sm"
      ? "min-h-[32px] px-2.5 text-[11px]"
      : "min-h-[40px] px-3.5 text-[13px]";
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isEditing}
      className={`pressable inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] font-bold transition-colors ${sizing} ${
        isEditing
          ? "bg-teal text-on-brand hover:bg-teal-hover"
          : "border border-line bg-surface text-ink hover:bg-muted"
      }`}
    >
      {isEditing ? (
        <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
      ) : (
        <Pencil className="h-3.5 w-3.5 text-ink-secondary" />
      )}
      {isEditing ? "Done" : "Edit"}
    </button>
  );
}

export function EditModeBanner({
  message = "Drag to move. Tap Done when finished.",
}: {
  message?: string;
}) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border border-lemon bg-lemon-soft px-3 py-2 text-[11.5px] font-semibold text-lemon-ink"
    >
      <Move className="h-3.5 w-3.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/** Tailwind classes for a schedule block depending on lock/edit/drag state. */
export function scheduleBlockStateClass(
  isEditing: boolean,
  isDragging: boolean
): string {
  if (!isEditing) return "pressable cursor-pointer";
  if (isDragging) return "z-30 touch-none select-none cursor-grabbing ring-2 ring-teal";
  return "touch-none select-none cursor-grab border-dashed";
}

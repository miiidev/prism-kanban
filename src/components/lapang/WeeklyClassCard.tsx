import React from "react";
import { COURSE_COLORS, pickCourseColor } from "../../lib/lapang/courseColors";
import { minutesToTime, timeToMinutes } from "../../lib/lapang/schedule/time";
import type { ClassBlock } from "../../lib/lapang/schedule/types";
import { splitCourseLabel } from "../../lib/lapang/timetable/weeklyGrid";
import { scheduleBlockStateClass } from "./EditMode";

export interface CardDragOffset {
  dx: number;
  dy: number;
  deltaMin: number;
}

export interface WeeklyClassCardProps {
  cls: ClassBlock;
  top: number;
  height: number;
  isEditing: boolean;
  dragOffset: CardDragOffset | null;
  onOpen: (cls: ClassBlock) => void;
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>, cls: ClassBlock) => void;
  onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLButtonElement>, cls: ClassBlock) => void;
  onPointerCancel: () => void;
}

/** ProReg-style class block: big two-line course code, times in the corners. */
export function WeeklyClassCard({
  cls,
  top,
  height,
  isEditing,
  dragOffset,
  onOpen,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: WeeklyClassCardProps) {
  const col = COURSE_COLORS[cls.color ?? pickCourseColor(cls.name)];
  const label = splitCourseLabel(cls.name);
  const isDragging = dragOffset !== null;
  const sMin = timeToMinutes(cls.start);
  const eMin = timeToMinutes(cls.end);
  const liveStart = isDragging ? minutesToTime(sMin + dragOffset.deltaMin) : cls.start;
  const liveEnd = isDragging ? minutesToTime(eMin + dragOffset.deltaMin) : cls.end;
  const showTimes = height >= 72;
  const showTitle = height >= 96;

  return (
    <button
      type="button"
      title={`${cls.name} · ${cls.start}–${cls.end}${cls.venue ? ` · ${cls.venue}` : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        if (!isEditing) onOpen(cls);
      }}
      onPointerDown={(e) => onPointerDown(e, cls)}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => onPointerUp(e, cls)}
      onPointerCancel={onPointerCancel}
      style={{
        top: `${top}px`,
        height: `${height}px`,
        backgroundColor: col.border,
        borderColor: isEditing ? col.ink : "transparent",
        color: col.ink,
        transform: isDragging
          ? `translate(${dragOffset.dx}px, ${dragOffset.dy}px) rotate(-2deg) scale(1.03)`
          : undefined,
      }}
      className={`absolute inset-x-0 flex flex-col ${
        showTimes ? "justify-between" : "justify-center"
      } overflow-hidden rounded-xl border-[1.5px] px-2 py-1.5 text-center ${
        isDragging ? "shadow-lg" : ""
      } ${scheduleBlockStateClass(isEditing, isDragging)}`}
    >
      {showTimes && (
        <span className="self-start font-mono text-[9px] leading-none font-semibold opacity-80">
          {liveStart}
        </span>
      )}

      <span className="flex min-w-0 flex-col items-center gap-0.5">
        {label.number ? (
          <span className="text-[19px] leading-none font-extrabold tracking-tight">
            {label.prefix}
            <br />
            {label.number}
          </span>
        ) : (
          <span className="line-clamp-2 text-[12px] leading-tight font-extrabold break-words">
            {label.prefix}
          </span>
        )}
        {showTitle && label.title && (
          <span className="line-clamp-3 text-[8px] leading-[1.15] font-bold tracking-wide uppercase">
            {label.title}
          </span>
        )}
        {showTitle && cls.venue && (
          <span className="max-w-full truncate font-mono text-[8.5px] opacity-75">
            {cls.venue}
          </span>
        )}
      </span>

      {showTimes && (
        <span className="self-end font-mono text-[9px] leading-none font-semibold opacity-80">
          {liveEnd}
        </span>
      )}
    </button>
  );
}

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MoveHorizontal } from "lucide-react";
import { getNowTimeMY, getTodayMY, getWeekdayIndex, type WeekdayIndex } from "../../lib/lapang/dates";
import { timeToMinutes } from "../../lib/lapang/schedule/time";
import type { ClassBlock } from "../../lib/lapang/schedule/types";
import {
  columnPitchFor,
  findLapangGaps,
  gridHourRange,
  type HourRange,
  initialScrollIndex,
  visibleGridDays,
} from "../../lib/lapang/timetable/weeklyGrid";
import { useGridDrag } from "./useGridDrag";
import { WeeklyClassCard } from "./WeeklyClassCard";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const PX_PER_HOUR = 64;
const GUTTER_PX = 36;
const COL_GAP_PX = 6;
const TOP_PAD_PX = 8;
const CHIP_ROW_PX = 34;
const CHIP_GAP_PX = 8;
const FALLBACK_PITCH_PX = 94;
const SWIPE_HINT_KEY = "lapang.hint.timetableSwipe.v1";

export interface WeeklyClassGridProps {
  classes: readonly ClassBlock[];
  isEditing: boolean;
  onOpenClass: (cls: ClassBlock) => void;
  onMoveClass: (
    cls: ClassBlock,
    next: { day: WeekdayIndex; start: string; end: string }
  ) => void;
  onAddAtDay: (day: WeekdayIndex) => void;
}

function readSwipeHintSeen(): boolean {
  try {
    return window.localStorage.getItem(SWIPE_HINT_KEY) === "1";
  } catch {
    return true;
  }
}

function markSwipeHintSeen() {
  try {
    window.localStorage.setItem(SWIPE_HINT_KEY, "1");
  } catch {
    // ignore
  }
}

function useElementWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function WeeklyClassGrid({
  classes,
  isEditing,
  onOpenClass,
  onMoveClass,
  onAddAtDay,
}: WeeklyClassGridProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const viewportW = useElementWidth(scrollerRef);

  const days = useMemo(() => visibleGridDays(classes, isEditing), [classes, isEditing]);
  const range = useMemo(() => gridHourRange(classes), [classes]);
  const pitch =
    viewportW > 0 ? columnPitchFor(viewportW + COL_GAP_PX, days.length) : FALLBACK_PITCH_PX;
  const colW = pitch - COL_GAP_PX;
  const trackW = days.length * pitch - COL_GAP_PX;
  const maxScroll = Math.max(0, trackW - viewportW);

  const todayDay = getWeekdayIndex(getTodayMY());
  const initialLeft = Math.min(maxScroll, initialScrollIndex(days, todayDay) * pitch);

  const [scrollX, setScrollX] = useState<number | null>(null);
  const layoutKey = `${days.join(",")}|${Math.round(pitch)}|${viewportW > 0}`;
  const [prevLayoutKey, setPrevLayoutKey] = useState(layoutKey);
  if (prevLayoutKey !== layoutKey) {
    setPrevLayoutKey(layoutKey);
    setScrollX(null);
  }
  const currentX = scrollX ?? initialLeft;
  const canLeft = currentX > 2;
  const canRight = currentX < maxScroll - 2;

  const [hintSeen, setHintSeen] = useState(readSwipeHintSeen);
  const showCoach = !hintSeen && !isEditing && maxScroll > 0;

  const initialLeftRef = useRef(initialLeft);
  initialLeftRef.current = initialLeft;
  useLayoutEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollLeft = initialLeftRef.current;
  }, [layoutKey]);

  const { drag, suppressClickRef, handlers } = useGridDrag({
    isEditing,
    days,
    pitch,
    pxPerHour: PX_PER_HOUR,
    range,
    scrollerRef,
    onOpen: onOpenClass,
    onMove: onMoveClass,
  });

  function dismissCoach() {
    if (hintSeen) return;
    setHintSeen(true);
    markSwipeHintSeen();
  }

  function handleScroll(e: React.UIEvent<HTMLDivElement>) {
    const left = e.currentTarget.scrollLeft;
    setScrollX(left);
    if (Math.abs(left - initialLeft) > pitch / 2) dismissCoach();
  }

  function scrollByDays(delta: number) {
    scrollerRef.current?.scrollBy({ left: delta * pitch, behavior: "smooth" });
    dismissCoach();
  }

  const minToY = (mins: number) =>
    TOP_PAD_PX + ((mins - range.startHour * 60) / 60) * PX_PER_HOUR;
  const bodyH = minToY(range.endHour * 60) + TOP_PAD_PX;
  const hours = Array.from(
    { length: range.endHour - range.startHour + 1 },
    (_, i) => range.startHour + i
  );
  const nowMin = timeToMinutes(getNowTimeMY());
  const nowY =
    nowMin >= range.startHour * 60 && nowMin <= range.endHour * 60 ? minToY(nowMin) : null;
  const bodyTop = CHIP_ROW_PX + CHIP_GAP_PX;

  return (
    <div className="relative">
      {/* Opaque Sticky Time Gutter (prevents scrolled class blocks from clipping behind hours) */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-0 z-20 bg-surface border-r border-line"
        style={{ top: bodyTop, height: bodyH, width: GUTTER_PX }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 z-20"
        style={{ top: bodyTop, height: bodyH }}
      >
        {hours.map((hr) => (
          <div key={hr} className="absolute inset-x-0" style={{ top: minToY(hr * 60) }}>
            <span className="absolute -top-[7px] left-1 font-mono text-[9.5px] font-semibold text-ink-subtle">
              {String(hr).padStart(2, "0")}
            </span>
            <div className="border-t border-dashed border-line" style={{ marginLeft: GUTTER_PX }} />
          </div>
        ))}
      </div>

      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className={`relative overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          drag ? "" : "snap-x snap-mandatory"
        }`}
        style={{ marginLeft: GUTTER_PX }}
      >
        <div style={{ width: trackW }}>
          <div className="flex" style={{ gap: COL_GAP_PX, height: CHIP_ROW_PX }}>
            {days.map((d) => (
              <span
                key={d}
                style={{ width: colW }}
                className={`flex shrink-0 snap-start items-center justify-center rounded-[10px] text-xs ${
                  d === todayDay
                    ? "bg-teal font-extrabold text-on-brand"
                    : "border border-line bg-surface font-semibold text-ink-secondary"
                }`}
              >
                {DAY_LABELS[d]}
              </span>
            ))}
          </div>

          <div className="flex" style={{ gap: COL_GAP_PX, height: bodyH, marginTop: CHIP_GAP_PX }}>
            {days.map((day, dayPos) => (
              <DayColumn
                key={day}
                width={colW}
                classes={classes.filter((c) => c.day === day)}
                range={range}
                minToY={minToY}
                isEditing={isEditing}
                nowY={day === todayDay && !isEditing ? nowY : null}
                onAdd={() => {
                  if (isEditing && !suppressClickRef.current) onAddAtDay(day);
                }}
                renderCard={(cls, top, height) => {
                  const active = drag?.id === cls.id && drag.moved ? drag : null;
                  return (
                    <WeeklyClassCard
                      key={cls.id}
                      cls={cls}
                      top={top}
                      height={height}
                      isEditing={isEditing}
                      dragOffset={
                        active
                          ? {
                              dx: (active.dayPos - dayPos) * pitch,
                              dy: (active.deltaMin / 60) * PX_PER_HOUR,
                              deltaMin: active.deltaMin,
                            }
                          : null
                      }
                      onOpen={onOpenClass}
                      {...handlers}
                    />
                  );
                }}
              />
            ))}
          </div>
        </div>
      </div>

      <ScrollHints
        canLeft={canLeft}
        canRight={canRight}
        onLeft={() => scrollByDays(-1)}
        onRight={() => scrollByDays(1)}
      />

      {showCoach && (
        <div className="pointer-events-none sticky bottom-24 z-30 -mt-12 flex h-12 items-center justify-center">
          <span className="inline-flex animate-pulse items-center gap-2 rounded-full bg-ink px-4 py-2 text-xs font-bold text-surface shadow-lg">
            <MoveHorizontal className="h-4 w-4" />
            Swipe to see other days
          </span>
        </div>
      )}
    </div>
  );
}

function ScrollHints({
  canLeft,
  canRight,
  onLeft,
  onRight,
}: {
  canLeft: boolean;
  canRight: boolean;
  onLeft: () => void;
  onRight: () => void;
}) {
  const chevron =
    "pressable absolute top-1 z-30 inline-flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink-secondary shadow-sm";
  return (
    <>
      {canRight && (
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 right-0 bottom-0 z-10 w-6 bg-gradient-to-l from-surface to-transparent"
        />
      )}
      {canLeft && (
        <button type="button" aria-label="Show earlier day" onClick={onLeft} className={`${chevron} left-1`}>
          <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2.4} />
        </button>
      )}
      {canRight && (
        <button type="button" aria-label="Show later day" onClick={onRight} className={`${chevron} right-0`}>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.4} />
        </button>
      )}
    </>
  );
}

function DayColumn({
  width,
  classes,
  range,
  minToY,
  isEditing,
  nowY,
  onAdd,
  renderCard,
}: {
  width: number;
  classes: ClassBlock[];
  range: HourRange;
  minToY: (mins: number) => number;
  isEditing: boolean;
  nowY: number | null;
  onAdd: () => void;
  renderCard: (cls: ClassBlock, top: number, height: number) => React.ReactNode;
}) {
  const gaps = isEditing ? [] : findLapangGaps(classes, range);
  return (
    <div
      style={{ width }}
      className={`relative shrink-0 snap-start ${isEditing ? "cursor-copy" : ""}`}
      onClick={onAdd}
    >
      {gaps.map((g) => (
        <div
          key={`gap_${g.startMin}`}
          aria-hidden
          style={{
            top: minToY(g.startMin) + 2,
            height: minToY(g.endMin) - minToY(g.startMin) - 4,
          }}
          className="pointer-events-none absolute inset-x-0 flex items-center justify-center rounded-xl border border-dashed border-teal/60 bg-teal-soft/50 text-center font-mono text-[9px] leading-tight font-bold text-teal-dark"
        >
          {Math.round((g.endMin - g.startMin) / 30) / 2}h
          <br />
          lapang
        </div>
      ))}

      {classes.map((cls) => {
        const sMin = timeToMinutes(cls.start);
        const eMin = timeToMinutes(cls.end);
        const top = minToY(sMin) + 2;
        const height = Math.max(28, minToY(eMin) - minToY(sMin) - 4);
        return renderCard(cls, top, height);
      })}

      {nowY !== null && (
        <div
          aria-hidden
          style={{ top: nowY }}
          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
        >
          <span className="-ml-1 h-2 w-2 rounded-full bg-teal" />
          <span className="h-[2px] flex-1 bg-teal" />
        </div>
      )}
    </div>
  );
}

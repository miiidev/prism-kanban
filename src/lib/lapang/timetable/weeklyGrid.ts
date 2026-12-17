import { addDays, getWeekdayIndex, type WeekdayIndex } from "../dates";
import { timeToMinutes } from "../schedule/time";
import type { ClassBlock } from "../schedule/types";

export interface HourRange {
  startHour: number;
  endHour: number;
}

export interface MinuteSpan {
  startMin: number;
  endMin: number;
}

const WEEKDAYS: WeekdayIndex[] = [0, 1, 2, 3, 4];
const DEFAULT_RANGE: HourRange = { startHour: 8, endHour: 18 };
const MIN_GAP_MINUTES = 120;
const SNAP_MINUTES = 15;

/**
 * Columns to draw. The grid scrolls sideways, so we no longer hide empty
 * weekdays: Mon–Fri always, plus any weekend day in use. Editing shows the
 * whole week so a class can be dragged onto any day.
 */
export function visibleGridDays(
  classes: readonly ClassBlock[],
  isEditing: boolean,
): WeekdayIndex[] {
  if (isEditing) return [...WEEKDAYS, 5, 6];
  const used = new Set(classes.map((c) => c.day));
  const weekend = ([5, 6] as WeekdayIndex[]).filter((d) => used.has(d));
  return [...WEEKDAYS, ...weekend];
}

/** Columns visible at once on a phone; the half column hints at scrolling. */
export const VISIBLE_COLUMNS = 3.5;
export const MIN_COLUMN_PITCH_PX = 84;

/**
 * Distance between column starts. Fits every day when there is room
 * (desktop, no scroll); otherwise shows 3.5 columns, never narrower than
 * the minimum readable width.
 */
export function columnPitchFor(viewportWidth: number, dayCount: number): number {
  const fitAll = viewportWidth / dayCount;
  if (fitAll >= viewportWidth / VISIBLE_COLUMNS) return fitAll;
  if (fitAll >= MIN_COLUMN_PITCH_PX * 1.5) return fitAll;
  return Math.max(MIN_COLUMN_PITCH_PX, viewportWidth / VISIBLE_COLUMNS);
}

/** Column to scroll to on open: today, else the next day that has a column. */
export function initialScrollIndex(
  days: readonly WeekdayIndex[],
  today: WeekdayIndex,
): number {
  for (let step = 0; step < 7; step++) {
    const idx = days.indexOf(((today + step) % 7) as WeekdayIndex);
    if (idx !== -1) return idx;
  }
  return 0;
}

/** 08–18 by default, widened to fit the earliest and latest class. */
export function gridHourRange(classes: readonly ClassBlock[]): HourRange {
  if (classes.length === 0) return DEFAULT_RANGE;
  const starts = classes.map((c) => timeToMinutes(c.start));
  const ends = classes.map((c) => timeToMinutes(c.end));
  return {
    startHour: Math.max(
      0,
      Math.min(DEFAULT_RANGE.startHour, Math.floor(Math.min(...starts) / 60)),
    ),
    endHour: Math.min(
      24,
      Math.max(DEFAULT_RANGE.endHour, Math.ceil(Math.max(...ends) / 60)),
    ),
  };
}

/** "CSC302 Software Eng" → { prefix: "CSC", number: "302", title: "Software Eng" } */
export function splitCourseLabel(name: string): {
  prefix: string;
  number: string;
  title: string;
} {
  const trimmed = name.trim();
  const match = trimmed.match(/^([A-Za-z]{2,5})\s?(\d{3,4}[A-Za-z]?)\b\s*[-–:|·]?\s*(.*)$/);
  if (!match) return { prefix: trimmed, number: "", title: "" };
  return {
    prefix: match[1].toUpperCase(),
    number: match[2].toUpperCase(),
    title: match[3].trim(),
  };
}

/** Free spans of at least 2h inside the grid for one day's classes. */
export function findLapangGaps(
  dayClasses: readonly ClassBlock[],
  range: HourRange,
): MinuteSpan[] {
  const gridStart = range.startHour * 60;
  const gridEnd = range.endHour * 60;
  const busy = dayClasses
    .map((c) => ({ startMin: timeToMinutes(c.start), endMin: timeToMinutes(c.end) }))
    .sort((a, b) => a.startMin - b.startMin);

  const gaps: MinuteSpan[] = [];
  let cursor = gridStart;
  for (const span of busy) {
    if (span.startMin - cursor >= MIN_GAP_MINUTES) {
      gaps.push({ startMin: cursor, endMin: span.startMin });
    }
    cursor = Math.max(cursor, span.endMin);
  }
  if (gridEnd - cursor >= MIN_GAP_MINUTES) {
    gaps.push({ startMin: cursor, endMin: gridEnd });
  }
  return gaps;
}

/** Converts a pointer offset into a snapped, clamped column + minute delta. */
export function computeDragTarget(params: {
  dx: number;
  dy: number;
  origDayPos: number;
  dayCount: number;
  origStartMin: number;
  origEndMin: number;
  pxPerHour: number;
  colWidth: number;
  range: HourRange;
}): { dayPos: number; deltaMin: number } {
  const rawCols = Math.round(params.dx / params.colWidth);
  const dayPos = Math.max(
    0,
    Math.min(params.dayCount - 1, params.origDayPos + rawCols),
  );
  const rawMin =
    Math.round(((params.dy / params.pxPerHour) * 60) / SNAP_MINUTES) *
    SNAP_MINUTES;
  const minDelta = params.range.startHour * 60 - params.origStartMin;
  const maxDelta = params.range.endHour * 60 - params.origEndMin;
  const deltaMin = Math.max(minDelta, Math.min(maxDelta, rawMin));
  // Normalise -0 (from rounding small upward drags) so "no change" is always 0.
  return { dayPos, deltaMin: deltaMin === 0 ? 0 : deltaMin };
}

/** Date of the class's next occurrence: today if it's on today's weekday. */
export function nextClassDate(today: string, day: WeekdayIndex): string {
  const offset = (day - getWeekdayIndex(today) + 7) % 7;
  return addDays(today, offset);
}

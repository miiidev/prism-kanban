import { getWeekdayIndex } from "../dates";
import { isMalaysianHoliday } from "../holidays/malaysia";
import {
  durationMinutes,
  MinuteInterval,
  minutesToTime,
  snapDown15,
  snapUp15,
  subtractIntervals,
  timeToMinutes,
} from "../schedule/time";
import { TimetableData } from "../schedule/types";

export const MIN_SESSION_MINUTES = 30;

export interface FreeBlock {
  date: string;
  startMin: number;
  endMin: number;
  start: string;
  end: string;
  durationMin: number;
}

export interface ReservedSlot {
  date: string;
  start: string;
  end: string;
}

/**
 * Computes real free ("lapang") blocks on `date` after subtracting:
 * - studyWindow boundaries (and `now` if `date === today`)
 * - daysOff and Malaysian public holidays (if enabled)
 * - fixed weekly classes on that weekday
 * - all-day or timed busy blocks
 * - already-reserved study sessions (from kept done sessions or other active plans)
 */
export function computeDayFreeBlocks(params: {
  date: string;
  timetable: TimetableData;
  today: string;
  now: string;
  reserved?: ReservedSlot[];
  minBlockMinutes?: number;
}): FreeBlock[] {
  const {
    date,
    timetable,
    today,
    now,
    reserved = [],
    minBlockMinutes = MIN_SESSION_MINUTES,
  } = params;

  if (date < today) return [];
  if (timetable.daysOff.includes(date)) return [];
  if (timetable.skipMalaysianHolidays && isMalaysianHoliday(date)) return [];

  // All-day busy block check
  const dayBusy = timetable.busy.filter((b) => b.date === date);
  if (dayBusy.some((b) => b.start === null || b.end === null)) {
    return [];
  }

  let winStart = timeToMinutes(timetable.studyWindow.start);
  const winEnd = timeToMinutes(timetable.studyWindow.end);
  if (date === today) {
    winStart = Math.max(winStart, snapUp15(timeToMinutes(now)));
  }
  if (winEnd <= winStart) return [];

  const weekday = getWeekdayIndex(date);
  const removals: MinuteInterval[] = [];

  const cancelledIdsToday = new Set(
    (timetable.cancelledClasses ?? [])
      .filter((c) => c.date === date)
      .map((c) => c.classId)
  );

  for (const cls of timetable.classes) {
    if (cls.day === weekday && !cancelledIdsToday.has(cls.id)) {
      removals.push({
        startMin: timeToMinutes(cls.start),
        endMin: timeToMinutes(cls.end),
      });
    }
  }

  for (const b of dayBusy) {
    if (b.start && b.end) {
      removals.push({
        startMin: timeToMinutes(b.start),
        endMin: timeToMinutes(b.end),
      });
    }
  }

  for (const r of reserved) {
    if (r.date === date) {
      removals.push({
        startMin: timeToMinutes(r.start),
        endMin: timeToMinutes(r.end),
      });
    }
  }

  const rawSegments = subtractIntervals(
    [{ startMin: winStart, endMin: winEnd }],
    removals
  );

  const blocks: FreeBlock[] = [];
  for (const seg of rawSegments) {
    const snappedStart = snapUp15(seg.startMin);
    const snappedEnd = snapDown15(seg.endMin);
    const dur = snappedEnd - snappedStart;
    if (dur >= minBlockMinutes) {
      blocks.push({
        date,
        startMin: snappedStart,
        endMin: snappedEnd,
        start: minutesToTime(snappedStart),
        end: minutesToTime(snappedEnd),
        durationMin: dur,
      });
    }
  }

  return blocks;
}

/**
 * Computes how many study minutes can realistically fit into a single free block
 * once mandatory breaks between sessions (max 120m per session) are respected.
 */
export function playableMinutesInBlock(
  blockDurationMin: number,
  breakMinutes: number
): number {
  if (blockDurationMin < MIN_SESSION_MINUTES) return 0;
  if (breakMinutes <= 0 || blockDurationMin <= 120) {
    return snapDown15(blockDurationMin);
  }
  let remaining = blockDurationMin;
  let usable = 0;
  while (remaining >= MIN_SESSION_MINUTES) {
    const chunk = Math.min(120, snapDown15(remaining));
    usable += chunk;
    remaining -= chunk + breakMinutes;
  }
  return usable;
}

/**
 * Remaining daily study cap in minutes after subtracting already-scheduled study sessions on `date`.
 */
export function computeRemainingDailyCapMinutes(params: {
  date: string;
  timetable: TimetableData;
  reservedSessions: ReservedSlot[];
}): number {
  const { date, timetable, reservedSessions } = params;
  const capMin = snapDown15(Math.round(timetable.maxHoursPerDay * 60));
  const usedMin = reservedSessions
    .filter((s) => s.date === date)
    .reduce((acc, s) => acc + durationMinutes(s.start, s.end), 0);
  return Math.max(0, snapDown15(capMin - usedMin));
}

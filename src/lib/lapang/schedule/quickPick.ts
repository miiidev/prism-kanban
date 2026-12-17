import { indexSessions, IndexedSession } from "../schedule/sessionIndex";
import {
  durationMinutes,
  minutesToTime,
  timeToMinutes,
} from "../schedule/time";
import { PlanRecord } from "../schedule/types";

export const QUICK_PICK_MINUTES = [15, 30, 45, 60, 90] as const;

export interface QuickPick extends IndexedSession {
  durMin: number;
}

const MINUTES_PER_DAY = 24 * 60;

function upcomingIncomplete(
  plans: PlanRecord[],
  today: string,
  now: string,
): QuickPick[] {
  const nowMin = timeToMinutes(now);
  return indexSessions(plans)
    .filter((s) => !s.done)
    .filter(
      (s) =>
        s.date > today || (s.date === today && timeToMinutes(s.start) > nowMin),
    )
    .map((s) => ({ ...s, durMin: durationMinutes(s.start, s.end) }))
    .filter((s) => s.durMin > 0);
}

function byUrgency(a: QuickPick, b: QuickPick): number {
  const dueA = a.dueDate ?? "9999-12-31";
  const dueB = b.dueDate ?? "9999-12-31";
  return dueA.localeCompare(dueB);
}

function bySlot(a: QuickPick, b: QuickPick): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  return a.start.localeCompare(b.start);
}

/**
 * Ranks future, incomplete study sessions that fit inside `minutes`.
 * Order: most urgent due date first, then the closest fit to the time available,
 * then the earliest scheduled slot. Pure and deterministic.
 */
export function rankQuickPicks(params: {
  plans: PlanRecord[];
  minutes: number;
  today: string;
  now: string;
}): QuickPick[] {
  const { plans, minutes, today, now } = params;
  return upcomingIncomplete(plans, today, now)
    .filter((s) => s.durMin <= minutes)
    .sort(
      (a, b) =>
        byUrgency(a, b) ||
        minutes - a.durMin - (minutes - b.durMin) ||
        bySlot(a, b),
    );
}

/**
 * Sessions longer than `minutes`, most urgent first: offered as a "head start"
 * focus block of `minutes` without moving the planned session.
 */
export function rankHeadStarts(params: {
  plans: PlanRecord[];
  minutes: number;
  today: string;
  now: string;
}): QuickPick[] {
  const { plans, minutes, today, now } = params;
  return upcomingIncomplete(plans, today, now)
    .filter((s) => s.durMin > minutes)
    .sort((a, b) => byUrgency(a, b) || bySlot(a, b));
}

/** Places a block of `durMin` starting at `now` rounded up to 5 minutes; null if it would cross midnight. */
export function placeAtNow(
  now: string,
  durMin: number,
): { start: string; end: string } | null {
  const startMin = Math.ceil(timeToMinutes(now) / 5) * 5;
  const endMin = startMin + durMin;
  if (endMin >= MINUTES_PER_DAY) return null;
  return { start: minutesToTime(startMin), end: minutesToTime(endMin) };
}

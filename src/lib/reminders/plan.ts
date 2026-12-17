import {
  addDays,
  formatDisplayTime,
  getNowTimeMY,
  getTodayMY,
  toEpochMY,
} from "../lapang/dates";
import { computeDayFreeBlocks } from "../lapang/schedule/freeTime";
import { collectReservedSlotsFromPlans } from "../lapang/schedule/multiPlan";
import { rankQuickPicks } from "../lapang/schedule/quickPick";
import { indexSessions } from "../lapang/schedule/sessionIndex";
import { timeToMinutes } from "../lapang/schedule/time";
import type { PlanRecord, TimetableData } from "../lapang/schedule/types";
import type { Prefs } from "../prefs";

export type ReminderKind = "session" | "gap" | "morning";

export interface PlannedReminder {
  id: string;
  kind: ReminderKind;
  fireAt: number;
  title: string;
  body: string;
  url: string;
}

const MIN_GAP_ALERT_MINUTES = 30;
const MORNING_PLAN_TIME = "08:00";
const MINUTE_MS = 60_000;

/** True when `time` falls inside [start, end), supporting windows that wrap past midnight. */
export function isWithinQuietHours(time: string, start: string, end: string): boolean {
  const t = timeToMinutes(time);
  const s = timeToMinutes(start);
  const e = timeToMinutes(end);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

function formatGapLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  return h > 0 ? `${h}h` : `${m}m`;
}

function sessionReminders(plans: PlanRecord[], lead: number): PlannedReminder[] {
  return indexSessions(plans)
    .filter((s) => !s.done)
    .map((s) => {
      const fireAt = toEpochMY(s.date, s.start) - lead * MINUTE_MS;
      return {
        id: `session:${s.sessionId}:${getNowTimeMY(fireAt)}`,
        kind: "session" as const,
        fireAt,
        title: `Starts in ${lead} min · ${s.stepTitle}`,
        body: `${formatDisplayTime(s.start)} - ${formatDisplayTime(s.end)} · ${s.planLabel}`,
        url: `/?focusSession=${encodeURIComponent(s.sessionId)}`,
      };
    });
}

function gapReminders(params: {
  plans: PlanRecord[];
  timetable: TimetableData;
  nowMs: number;
  lead: number;
}): PlannedReminder[] {
  const { plans, timetable, nowMs, lead } = params;
  const today = getTodayMY(nowMs);
  const now = getNowTimeMY(nowMs);
  const blocks = computeDayFreeBlocks({
    date: today,
    timetable,
    today,
    now,
    reserved: collectReservedSlotsFromPlans(plans),
    minBlockMinutes: MIN_GAP_ALERT_MINUTES,
  });

  return blocks.map((gap) => {
    const best = rankQuickPicks({
      plans,
      minutes: gap.durationMin,
      today,
      now,
    })[0];
    const length = formatGapLength(gap.durationMin);
    return {
      id: `gap:${today}:${gap.start}`,
      kind: "gap" as const,
      fireAt: toEpochMY(today, gap.start) - lead * MINUTE_MS,
      title: `${length} free gap at ${formatDisplayTime(gap.start)}`,
      body: best
        ? `Good fit for "${best.stepTitle}" (${best.durMin}m)`
        : "Open study window in your schedule",
      url: "/?tab=today",
    };
  });
}

function morningReminders(plans: PlanRecord[], nowMs: number): PlannedReminder[] {
  const today = getTodayMY(nowMs);
  const tomorrow = addDays(today, 1);
  const sessions = indexSessions(plans).filter((s) => !s.done);
  return [today, tomorrow].flatMap((date) => {
    const count = sessions.filter((s) => s.date === date).length;
    if (count === 0) return [];
    return [
      {
        id: `morning:${date}`,
        kind: "morning" as const,
        fireAt: toEpochMY(date, MORNING_PLAN_TIME),
        title: `${count} study block${count === 1 ? "" : "s"} planned today`,
        body: "Open Today to see your free gaps and first session.",
        url: "/?tab=today",
      },
    ];
  });
}

export function computeReminders(params: {
  plans: PlanRecord[];
  timetable: TimetableData;
  prefs: Prefs;
  nowMs: number;
  horizonMs: number;
}): PlannedReminder[] {
  const { plans, timetable, prefs, nowMs, horizonMs } = params;
  if (!prefs.reminders.enabled) return [];

  const lead = prefs.reminders.leadMinutes;
  const candidates: PlannedReminder[] = [
    ...sessionReminders(plans, lead),
    ...(prefs.reminders.gapAlerts
      ? gapReminders({ plans, timetable, nowMs, lead })
      : []),
    ...(prefs.reminders.morningPlan ? morningReminders(plans, nowMs) : []),
  ];

  const minMs = nowMs - MINUTE_MS;
  const maxMs = nowMs + horizonMs;

  return candidates
    .filter((r) => r.fireAt > minMs && r.fireAt <= maxMs)
    .filter(
      (r) =>
        !isWithinQuietHours(
          getNowTimeMY(r.fireAt),
          prefs.reminders.quietStart,
          prefs.reminders.quietEnd
        )
    )
    .sort((a, b) => a.fireAt - b.fireAt);
}

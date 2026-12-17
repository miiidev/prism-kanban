import {
  computeDayFreeBlocks,
  computeRemainingDailyCapMinutes,
  MIN_SESSION_MINUTES,
} from "../schedule/freeTime";
import { collectReservedSlotsFromPlans } from "../schedule/multiPlan";
import {
  durationMinutes,
  minutesToTime,
  snapDown15,
  timeToMinutes,
} from "../schedule/time";
import { PlanRecord, TimetableData } from "../schedule/types";

export interface PullCandidate {
  planId: string;
  planLabel: string;
  planColor: NonNullable<PlanRecord["data"]["color"]>;
  stepId: string;
  stepTitle: string;
  sessionId: string;
  date: string;
  start: string;
  end: string;
  durMin: number;
  fitMin: number;
}

export interface PullIntoGapResult {
  updatedPlans: PlanRecord[];
  pulledTitle: string;
  pulledPlanLabel: string;
  placedStart: string;
  placedEnd: string;
}

/**
 * Lists ranked future incomplete study sessions eligible to be pulled into an open Lapang gap.
 * Powers the smart preview inside 07 · Lapang Gap Sheet!
 */
export function listPullCandidatesForGap(params: {
  plans: PlanRecord[];
  timetable: TimetableData;
  gapDate: string;
  gapStart: string;
  gapEnd: string;
  today: string;
  now: string;
}): PullCandidate[] {
  const { plans, timetable, gapDate, gapStart, gapEnd, today, now } = params;

  const allReserved = collectReservedSlotsFromPlans(plans);
  const remainingCap = computeRemainingDailyCapMinutes({
    date: gapDate,
    timetable,
    reservedSessions: allReserved,
  });

  if (remainingCap < MIN_SESSION_MINUTES) return [];

  const freeBlocks = computeDayFreeBlocks({
    date: gapDate,
    timetable,
    today,
    now,
    reserved: allReserved,
  });

  const reqStart = timeToMinutes(gapStart);
  const reqEnd = timeToMinutes(gapEnd);

  const matchingBlock = freeBlocks.find(
    (b) => b.startMin <= reqStart && b.endMin >= reqStart + MIN_SESSION_MINUTES
  );
  if (!matchingBlock) return [];

  const usableStart = Math.max(reqStart, matchingBlock.startMin);
  const usableEnd = Math.min(reqEnd, matchingBlock.endMin);
  const maxFitMin = snapDown15(
    Math.min(usableEnd - usableStart, remainingCap, 120)
  );
  if (maxFitMin < MIN_SESSION_MINUTES) return [];

  const candidates: PullCandidate[] = [];
  for (const plan of plans) {
    const label = plan.data.shortLabel ?? plan.title;
    const color = plan.data.color ?? "teal";
    for (const step of plan.data.steps) {
      if (step.done) continue;
      for (const sess of step.sessions) {
        if (sess.done) continue;
        const isLater =
          sess.date > gapDate ||
          (sess.date === gapDate && timeToMinutes(sess.start) >= usableEnd);
        if (!isLater) continue;

        const durMin = durationMinutes(sess.start, sess.end);
        const moveMin = Math.min(durMin, maxFitMin);
        const leftoverMin = durMin - moveMin;
        const fitMin =
          leftoverMin > 0 && leftoverMin < MIN_SESSION_MINUTES
            ? moveMin - MIN_SESSION_MINUTES >= MIN_SESSION_MINUTES
              ? moveMin - MIN_SESSION_MINUTES
              : 0
            : moveMin;

        if (fitMin < MIN_SESSION_MINUTES) continue;

        candidates.push({
          planId: plan.id,
          planLabel: label,
          planColor: color,
          stepId: step.id,
          stepTitle: step.title,
          sessionId: sess.id,
          date: sess.date,
          start: sess.start,
          end: sess.end,
          durMin,
          fitMin,
        });
      }
    }
  }

  candidates.sort((a, b) =>
    a.date === b.date
      ? a.start.localeCompare(b.start)
      : a.date.localeCompare(b.date)
  );

  return candidates;
}

/**
 * Pulls a specific (or earliest best-fit) future session into `[gapStart, gapEnd]` on `gapDate`.
 */
export function pullNextSessionIntoGap(params: {
  plans: PlanRecord[];
  timetable: TimetableData;
  gapDate: string;
  gapStart: string;
  gapEnd: string;
  today: string;
  now: string;
  preferredSessionId?: string;
}): PullIntoGapResult | null {
  const { plans, gapDate, gapStart, preferredSessionId } = params;

  const candidates = listPullCandidatesForGap(params);
  if (candidates.length === 0) return null;

  const chosen =
    (preferredSessionId
      ? candidates.find((c) => c.sessionId === preferredSessionId)
      : null) ?? candidates[0];

  const usableStart = timeToMinutes(gapStart);
  const placedStart = minutesToTime(usableStart);
  const placedEnd = minutesToTime(usableStart + chosen.fitMin);
  const remainAfterPull = chosen.durMin - chosen.fitMin;

  const updatedPlans = plans.map((plan) => {
    if (plan.id !== chosen.planId) return plan;
    return {
      ...plan,
      data: {
        ...plan.data,
        steps: plan.data.steps.map((step) => {
          if (step.id !== chosen.stepId) return step;
          const nextSessions = step.sessions.flatMap((s) => {
            if (s.id !== chosen.sessionId) return [s];
            if (remainAfterPull <= 0) {
              return [
                {
                  ...s,
                  date: gapDate,
                  start: placedStart,
                  end: placedEnd,
                },
              ];
            }
            const origStartMin = timeToMinutes(s.start);
            return [
              {
                id: `${s.id}_pulled`,
                date: gapDate,
                start: placedStart,
                end: placedEnd,
                done: false,
              },
              {
                ...s,
                start: minutesToTime(origStartMin + chosen.fitMin),
              },
            ];
          });
          nextSessions.sort((a, b) =>
            a.date === b.date
              ? a.start.localeCompare(b.start)
              : a.date.localeCompare(b.date)
          );
          return { ...step, sessions: nextSessions };
        }),
      },
    };
  });

  return {
    updatedPlans,
    pulledTitle: chosen.stepTitle,
    pulledPlanLabel: chosen.planLabel,
    placedStart,
    placedEnd,
  };
}

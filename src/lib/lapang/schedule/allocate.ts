import { addDays, diffDays } from "../dates";
import {
  computeDayFreeBlocks,
  computeRemainingDailyCapMinutes,
  MIN_SESSION_MINUTES,
  playableMinutesInBlock,
  ReservedSlot,
} from "../schedule/freeTime";
import { durationMinutes, snapUp15 } from "../schedule/time";
import { Deliverable, PlanStep, TimetableData } from "../schedule/types";

export interface DayStepAllocation {
  date: string;
  stepId: string;
  stepOrder: number;
  minutes: number;
}

export interface AllocationResult {
  allocations: DayStepAllocation[];
  unscheduledByStepId: Map<string, number>; // minutes
}

const MAX_SINGLE_DAY_STEP_CHUNK = 120; // prefer <=2h chunks per step per day before spreading

/**
 * Phase 1: Backward Hour Allocator.
 * Allocates remaining incomplete minutes of each step backward from `(due_date - bufferDays)` down to `today`.
 */
export function allocateStepsBackward(params: {
  deliverables: Deliverable[];
  steps: PlanStep[];
  timetable: TimetableData;
  today: string;
  now: string;
  reserved: ReservedSlot[];
  bufferDays: number;
}): AllocationResult {
  const {
    deliverables,
    steps,
    timetable,
    today,
    now,
    reserved,
    bufferDays,
  } = params;

  const confirmedDueById = new Map<string, string>();
  let fallbackDue: string | null = null;
  for (const del of deliverables) {
    if (del.date_confirmed && del.due_date) {
      confirmedDueById.set(del.id, del.due_date);
      if (!fallbackDue || del.due_date > fallbackDue) {
        fallbackDue = del.due_date;
      }
    }
  }

  // Keep track of per-day remaining playable capacity across all steps
  const dayCapCache = new Map<string, number>();
  function getDayAvailableMinutes(date: string): number {
    const cached = dayCapCache.get(date);
    if (cached !== undefined) return cached;

    const blocks = computeDayFreeBlocks({
      date,
      timetable,
      today,
      now,
      reserved,
    });
    const blockPlayable = blocks.reduce(
      (sum, b) => sum + playableMinutesInBlock(b.durationMin, timetable.breakMinutes),
      0
    );
    const dailyCap = computeRemainingDailyCapMinutes({
      date,
      timetable,
      reservedSessions: reserved,
    });
    const avail = Math.min(blockPlayable, dailyCap);
    dayCapCache.set(date, avail);
    return avail;
  }

  const allocations: DayStepAllocation[] = [];
  const unscheduledByStepId = new Map<string, number>();

  // Group steps by effective due date, then process latest step order first (backward from deadline!)
  const sortedSteps = [...steps].sort((a, b) => b.order - a.order);

  for (const step of sortedSteps) {
    if (step.done) {
      unscheduledByStepId.set(step.id, 0);
      continue;
    }

    const doneMinutes = step.sessions
      .filter((s) => s.done)
      .reduce((sum, s) => sum + durationMinutes(s.start, s.end), 0);
    const targetMinutes = snapUp15(Math.round(step.est_hours * 60));
    let remainingMin = Math.max(0, targetMinutes - doneMinutes);

    if (remainingMin === 0) {
      unscheduledByStepId.set(step.id, 0);
      continue;
    }

    const rawDue =
      (step.deliverable_id ? confirmedDueById.get(step.deliverable_id) : null) ??
      fallbackDue;

    if (!rawDue) {
      // Unconfirmed deliverable -> do not schedule yet
      unscheduledByStepId.set(step.id, remainingMin);
      continue;
    }

    // Effective last working day = max(today, min(rawDue, rawDue - bufferDays))
    let lastWorkDay = addDays(rawDue, -Math.max(0, bufferDays));
    if (lastWorkDay < today && rawDue >= today) {
      // If buffer eats past today, allow working up to rawDue itself rather than dropping hours
      lastWorkDay = rawDue;
    }

    if (lastWorkDay < today) {
      unscheduledByStepId.set(step.id, remainingMin);
      continue;
    }

    const spanDays = diffDays(today, lastWorkDay);

    // Pass 1: Walk backward from lastWorkDay -> today taking up to MAX_SINGLE_DAY_STEP_CHUNK (2h) per day
    // Pass 2: If still remaining, fill any leftover capacity on those same days backward
    for (const maxPerPass of [MAX_SINGLE_DAY_STEP_CHUNK, 12 * 60]) {
      if (remainingMin <= 0) break;
      for (let offset = spanDays; offset >= 0; offset--) {
        if (remainingMin <= 0) break;
        const date = addDays(today, offset);
        const avail = getDayAvailableMinutes(date);
        if (avail < MIN_SESSION_MINUTES) continue;

        let take = Math.min(avail, remainingMin, maxPerPass);
        // Avoid leaving a tiny <30m orphan remainder when possible
        if (
          remainingMin - take > 0 &&
          remainingMin - take < MIN_SESSION_MINUTES
        ) {
          if (avail >= remainingMin) {
            take = remainingMin;
          } else if (take - MIN_SESSION_MINUTES >= MIN_SESSION_MINUTES) {
            take -= MIN_SESSION_MINUTES;
          }
        }

        if (take < MIN_SESSION_MINUTES && remainingMin >= MIN_SESSION_MINUTES) {
          continue;
        }
        if (take <= 0) continue;

        const existingAlloc = allocations.find(
          (a) => a.date === date && a.stepId === step.id
        );
        if (existingAlloc) {
          existingAlloc.minutes += take;
        } else {
          allocations.push({
            date,
            stepId: step.id,
            stepOrder: step.order,
            minutes: take,
          });
        }
        dayCapCache.set(date, avail - take);
        remainingMin -= take;
      }
    }

    unscheduledByStepId.set(step.id, Math.max(0, remainingMin));
  }

  return { allocations, unscheduledByStepId };
}

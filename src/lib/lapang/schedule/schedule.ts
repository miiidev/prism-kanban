import { allocateStepsBackward } from "../schedule/allocate";
import { ReservedSlot } from "../schedule/freeTime";
import { layoutDailyAllocations } from "../schedule/layout";
import { durationHours } from "../schedule/time";
import { PlanData, TimetableData } from "../schedule/types";

export interface SchedulePlanOutput {
  planData: PlanData;
  scheduledHours: number;
  unscheduledHours: number;
  overloadStepTitles: string[];
  usedDates: string[];
}

/**
 * Deterministic Two-Phase Backward Scheduler Orchestrator.
 * Preserves all `done: true` sessions and schedules remaining step hours into open free gaps.
 */
export function schedulePlan(params: {
  planData: PlanData;
  timetable: TimetableData;
  today: string;
  now: string;
  reserved?: ReservedSlot[];
}): SchedulePlanOutput {
  const { planData, timetable, today, now, reserved = [] } = params;

  // Preserve done sessions and treat any done sessions on >= today as reserved slots too
  const keptDoneSlots: ReservedSlot[] = planData.steps.flatMap((step) =>
    step.sessions
      .filter((s) => s.done && s.date >= today)
      .map((s) => ({ date: s.date, start: s.start, end: s.end }))
  );

  const allReserved = [...reserved, ...keptDoneSlots];

  const { allocations, unscheduledByStepId } = allocateStepsBackward({
    deliverables: planData.deliverables,
    steps: planData.steps,
    timetable,
    today,
    now,
    reserved: allReserved,
    bufferDays: planData.settings.bufferDays,
  });

  const { sessionsByStepId, spilloverByStepId } = layoutDailyAllocations({
    allocations,
    timetable,
    today,
    now,
    reserved: allReserved,
  });

  let scheduledHours = 0;
  let unscheduledHours = 0;
  const overloadStepTitles: string[] = [];
  const usedDateSet = new Set<string>();

  const nextSteps = planData.steps.map((step) => {
    const keptDone = step.sessions.filter((s) => s.done);
    if (step.done) {
      return {
        ...step,
        sessions: keptDone,
        unscheduled_hours: 0,
      };
    }

    const newlyPlaced = sessionsByStepId.get(step.id) ?? [];
    for (const s of newlyPlaced) {
      scheduledHours += durationHours(s.start, s.end);
      usedDateSet.add(s.date);
    }

    const unschedMin =
      (unscheduledByStepId.get(step.id) ?? 0) +
      (spilloverByStepId.get(step.id) ?? 0);
    const stepUnschedHrs = Math.round((unschedMin / 60) * 100) / 100;

    if (stepUnschedHrs > 0) {
      unscheduledHours += stepUnschedHrs;
      overloadStepTitles.push(step.title);
    }

    const mergedSessions = [...keptDone, ...newlyPlaced].sort((a, b) =>
      a.date === b.date
        ? a.start.localeCompare(b.start)
        : a.date.localeCompare(b.date)
    );

    return {
      ...step,
      sessions: mergedSessions,
      unscheduled_hours: stepUnschedHrs,
    };
  });

  return {
    planData: {
      ...planData,
      steps: nextSteps,
    },
    scheduledHours: Math.round(scheduledHours * 100) / 100,
    unscheduledHours: Math.round(unscheduledHours * 100) / 100,
    overloadStepTitles,
    usedDates: [...usedDateSet].sort(),
  };
}

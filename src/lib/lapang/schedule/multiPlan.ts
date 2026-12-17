import { ReservedSlot } from "../schedule/freeTime";
import { schedulePlan } from "../schedule/schedule";
import { PlanData, PlanRecord, TimetableData } from "../schedule/types";

function earliestConfirmedDue(plan: PlanData): string {
  const dues = plan.deliverables
    .filter((d) => d.date_confirmed && d.due_date)
    .map((d) => d.due_date as string)
    .sort();
  return dues[0] ?? "9999-12-31";
}

export function collectReservedSlotsFromPlans(
  plans: PlanRecord[],
  excludePlanId?: string
): ReservedSlot[] {
  return plans
    .filter((p) => p.id !== excludePlanId)
    .flatMap((p) =>
      p.data.steps.flatMap((step) =>
        step.sessions.map((s) => ({
          date: s.date,
          start: s.start,
          end: s.end,
        }))
      )
    );
}

/**
 * Cross-plan collision-free Reshuffle ("Fell behind? Reshuffle").
 * Orders active plans by earliest due date so urgent deadlines get priority slots first,
 * keeps all completed sessions intact, and guarantees 0 overlaps across all courses.
 */
export function reshuffleAllPlans(params: {
  plans: PlanRecord[];
  timetable: TimetableData;
  today: string;
  now: string;
}): {
  plans: PlanRecord[];
  totalScheduledHours: number;
  totalUnscheduledHours: number;
} {
  const { plans, timetable, today, now } = params;

  const ordered = [...plans].sort((a, b) =>
    earliestConfirmedDue(a.data).localeCompare(earliestConfirmedDue(b.data))
  );

  // Start with all already-done sessions across every plan reserved so no plan collides with them
  const reserved: ReservedSlot[] = ordered.flatMap((p) =>
    p.data.steps.flatMap((step) =>
      step.sessions
        .filter((s) => s.done && s.date >= today)
        .map((s) => ({ date: s.date, start: s.start, end: s.end }))
    )
  );

  let totalScheduledHours = 0;
  let totalUnscheduledHours = 0;
  const updatedById = new Map<string, PlanRecord>();

  for (const plan of ordered) {
    const res = schedulePlan({
      planData: plan.data,
      timetable,
      today,
      now,
      reserved,
    });

    totalScheduledHours += res.scheduledHours;
    totalUnscheduledHours += res.unscheduledHours;

    // Reserve newly placed incomplete sessions so subsequent plans never collide
    for (const step of res.planData.steps) {
      for (const s of step.sessions) {
        if (!s.done) {
          reserved.push({ date: s.date, start: s.start, end: s.end });
        }
      }
    }

    updatedById.set(plan.id, {
      ...plan,
      data: res.planData,
    });
  }

  return {
    plans: plans.map((p) => updatedById.get(p.id) ?? p),
    totalScheduledHours: Math.round(totalScheduledHours * 100) / 100,
    totalUnscheduledHours: Math.round(totalUnscheduledHours * 100) / 100,
  };
}

export interface PlanFitPreview {
  scheduledPlanData: PlanData;
  scheduledHours: number;
  unscheduledHours: number;
  gapCount: number;
  lastSessionDate: string | null;
  overloadStepTitles: string[];
}

/**
 * Live deterministic fit preview for /review ("Fits in 4 open gaps before 17 Dec · 0 clashes").
 */
export function previewPlanFit(params: {
  draftPlanData: PlanData;
  existingPlans: PlanRecord[];
  excludePlanId?: string;
  timetable: TimetableData;
  today: string;
  now: string;
}): PlanFitPreview {
  const {
    draftPlanData,
    existingPlans,
    excludePlanId,
    timetable,
    today,
    now,
  } = params;

  const reserved = collectReservedSlotsFromPlans(existingPlans, excludePlanId);
  const res = schedulePlan({
    planData: draftPlanData,
    timetable,
    today,
    now,
    reserved,
  });

  const newSessions = res.planData.steps.flatMap((s) =>
    s.sessions.filter((sess) => !sess.done)
  );

  return {
    scheduledPlanData: res.planData,
    scheduledHours: res.scheduledHours,
    unscheduledHours: res.unscheduledHours,
    gapCount: newSessions.length,
    lastSessionDate:
      res.usedDates.length > 0
        ? res.usedDates[res.usedDates.length - 1]
        : null,
    overloadStepTitles: res.overloadStepTitles,
  };
}

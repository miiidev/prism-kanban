import { CourseColorKey } from "../courseColors";
import { PlanRecord } from "../schedule/types";

/** One study session with the plan/step context needed by quick-pick, check-in and reminders. */
export interface IndexedSession {
  planId: string;
  planLabel: string;
  planColor: CourseColorKey;
  dueDate: string | null;
  stepId: string;
  stepTitle: string;
  stepIndex: number;
  stepCount: number;
  sessionId: string;
  date: string;
  start: string;
  end: string;
  done: boolean;
}

/** Earliest due date across a plan's deliverables, or null when none is set. */
export function earliestDueDate(plan: PlanRecord): string | null {
  const dates = plan.data.deliverables
    .map((d) => d.due_date)
    .filter((d): d is string => Boolean(d))
    .sort();
  return dates[0] ?? null;
}

export function indexSessions(plans: PlanRecord[]): IndexedSession[] {
  return plans.flatMap((plan) => {
    const steps = [...plan.data.steps].sort((a, b) => a.order - b.order);
    const dueDate = earliestDueDate(plan);
    return steps.flatMap((step, stepIndex) =>
      step.sessions.map((session) => ({
        planId: plan.id,
        planLabel: plan.data.shortLabel ?? plan.title,
        planColor: plan.data.color ?? "teal",
        dueDate,
        stepId: step.id,
        stepTitle: step.title,
        stepIndex,
        stepCount: steps.length,
        sessionId: session.id,
        date: session.date,
        start: session.start,
        end: session.end,
        done: session.done,
      })),
    );
  });
}

export function focusUrl(s: {
  planId: string;
  stepId: string;
  sessionId: string;
}): string {
  return `/focus?planId=${encodeURIComponent(s.planId)}&stepId=${encodeURIComponent(s.stepId)}&sessionId=${encodeURIComponent(s.sessionId)}`;
}

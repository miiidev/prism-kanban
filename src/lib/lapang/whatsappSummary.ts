import { diffDays, formatDisplayDate, formatDisplayTime } from "./dates";
import { PlanRecord } from "./schedule/types";

/**
 * Generates a clean, WhatsApp-ready progress summary for solo or group university assignments.
 */
export function buildWhatsAppSummary(
  plan: PlanRecord,
  todayStr: string
): string {
  const del = plan.data.deliverables[0];
  const dueLine = del?.due_date
    ? `Due: ${formatDisplayDate(del.due_date)}${
        del.due_time ? `, ${formatDisplayTime(del.due_time)}` : ""
      } (${formatDueCountdown(todayStr, del.due_date)})`
    : "Due: Unconfirmed";

  const totalSteps = plan.data.steps.length;
  const doneSteps = plan.data.steps.filter((s) => s.done).length;
  const pct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;

  const stepLines = [...plan.data.steps]
    .sort((a, b) => a.order - b.order)
    .map((step, i) => {
      const box = step.done ? "[x]" : "[ ]";
      const ownerTag = step.owner ? ` (@${step.owner})` : "";
      return `${box} ${i + 1}. ${step.title} — ${step.est_hours}h${ownerTag}`;
    });

  return [
    `*${plan.title}*`,
    dueLine,
    `Progress: ${doneSteps}/${totalSteps} steps (${pct}%)`,
    "",
    ...stepLines,
    "",
    "_Planned with Prism Kanban_",
  ].join("\n");
}

function formatDueCountdown(todayStr: string, dueStr: string): string {
  const days = diffDays(todayStr, dueStr);
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "due today";
  if (days === 1) return "tomorrow";
  return `${days}d left`;
}

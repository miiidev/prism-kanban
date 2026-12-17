import { useEffect } from "react";
import type { PlanRecord, TimetableData } from "../../lib/lapang/schedule/types";
import { usePrefs } from "../../lib/prefs";
import { computeReminders, type PlannedReminder } from "../../lib/reminders/plan";

const SHOWN_KEY = "prism:v1:reminders_shown";
const SNOOZE_KEY = "prism:v1:reminders_snoozed";
const HORIZON_MS = 12 * 60 * 60 * 1000;
const RESCHEDULE_MS = 15 * 60 * 1000;
const MAX_SHOWN_IDS = 200;
const SNOOZE_MS = 10 * 60 * 1000;

interface ActionNotificationOptions extends NotificationOptions {
  actions?: Array<{ action: string; title: string }>;
}

function readShown(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function markShown(id: string) {
  const next = [...readShown().filter((x) => x !== id), id].slice(-MAX_SHOWN_IDS);
  window.localStorage.setItem(SHOWN_KEY, JSON.stringify(next));
}

function isReminder(x: unknown): x is PlannedReminder {
  if (typeof x !== "object" || x === null) return false;
  const r = x as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.fireAt === "number" &&
    typeof r.title === "string" &&
    typeof r.body === "string" &&
    typeof r.url === "string" &&
    r.url.startsWith("/") &&
    !r.url.startsWith("//")
  );
}

function readSnoozes(nowMs: number): PlannedReminder[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SNOOZE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter(isReminder).filter((r) => r.fireAt > nowMs - 60_000)
      : [];
  } catch {
    return [];
  }
}

function addSnooze(reminder: PlannedReminder) {
  const next = [...readSnoozes(Date.now()).filter((r) => r.id !== reminder.id), reminder];
  window.localStorage.setItem(SNOOZE_KEY, JSON.stringify(next));
}

function actionsFor(r: PlannedReminder): ActionNotificationOptions["actions"] {
  if (r.kind === "session") {
    return [
      { action: "open", title: "Start focus" },
      { action: "snooze", title: "Snooze 10 min" },
    ];
  }
  if (r.kind === "gap") return [{ action: "open", title: "Pull it in" }];
  return [];
}

async function showReminder(r: PlannedReminder) {
  if (readShown().includes(r.id)) return;
  markShown(r.id);
  const options: ActionNotificationOptions = {
    body: r.body,
    tag: r.id,
    icon: "/icon-192.png",
    data: { url: r.url, reminder: r },
    actions: actionsFor(r),
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(r.title, options);
    } else {
      new Notification(r.title, { body: r.body, tag: r.id, icon: "/icon-192.png" });
    }
  } catch {
    // Ignore browser notification denial or closed context
  }
}

/**
 * Schedules local session, gap, and morning reminders while Prism Kanban is open.
 */
export function ReminderScheduler({
  plans,
  timetable,
}: {
  plans: PlanRecord[];
  timetable: TimetableData;
}) {
  const prefs = usePrefs();

  useEffect(() => {
    if (!prefs.reminders.enabled) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      return;
    }

    let timers: number[] = [];

    const scheduleAll = () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers = [];
      const nowMs = Date.now();
      const shown = new Set(readShown());
      const planned = computeReminders({
        plans,
        timetable,
        prefs,
        nowMs,
        horizonMs: HORIZON_MS,
      });
      const snoozes = readSnoozes(nowMs);

      for (const r of [...planned, ...snoozes]) {
        if (shown.has(r.id)) continue;
        const delay = Math.max(0, r.fireAt - nowMs);
        timers.push(window.setTimeout(() => void showReminder(r), delay));
      }
    };

    scheduleAll();
    const intervalId = window.setInterval(scheduleAll, RESCHEDULE_MS);

    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; reminder?: unknown } | null;
      if (data?.type !== "PRISM_SNOOZE_REMINDER" || !isReminder(data.reminder)) return;
      const snoozed: PlannedReminder = {
        ...data.reminder,
        id: `${data.reminder.id}:snooze:${Date.now()}`,
        fireAt: Date.now() + SNOOZE_MS,
      };
      addSnooze(snoozed);
      timers.push(window.setTimeout(() => void showReminder(snoozed), SNOOZE_MS));
    };

    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      window.clearInterval(intervalId);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
    };
  }, [plans, timetable, prefs]);

  return null;
}

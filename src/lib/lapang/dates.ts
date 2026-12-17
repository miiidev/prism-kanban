/**
 * Pure plain-string date & time utilities locked to Asia/Kuala_Lumpur (UTC+8, no DST).
 * Never stores or passes JS Date objects across domain boundaries.
 */

export const MY_TIMEZONE = "Asia/Kuala_Lumpur";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidDateStr(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTimeStr(value: string): boolean {
  return TIME_RE.test(value);
}

/** Returns current date in Asia/Kuala_Lumpur as "YYYY-MM-DD" */
export function getTodayMY(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

/** Returns current 24-hour time in Asia/Kuala_Lumpur as "HH:MM" */
export function getNowTimeMY(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: MY_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(nowMs));
  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h === "24" ? "00" : h}:${m}`;
}

/** Adds deltaDays to "YYYY-MM-DD" using pure UTC calendar math */
export function addDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Returns (b - a) in whole calendar days */
export function diffDays(aDateStr: string, bDateStr: string): number {
  const [ay, am, ad] = aDateStr.split("-").map(Number);
  const [by, bm, bd] = bDateStr.split("-").map(Number);
  const aMs = Date.UTC(ay, am - 1, ad);
  const bMs = Date.UTC(by, bm - 1, bd);
  return Math.round((bMs - aMs) / 86_400_000);
}

/** Monday = 0 .. Sunday = 6 */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export function getWeekdayIndex(dateStr: string): WeekdayIndex {
  const [y, m, d] = dateStr.split("-").map(Number);
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return ((jsDay + 6) % 7) as WeekdayIndex;
}

const SHORT_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Formats "2026-12-18" -> "Fri 18 Dec" */
export function formatDisplayDate(dateStr: string): string {
  if (!isValidDateStr(dateStr)) return dateStr;
  const [, m, d] = dateStr.split("-").map(Number);
  const wd = SHORT_DAYS[getWeekdayIndex(dateStr)];
  const mon = SHORT_MONTHS[m - 1];
  return `${wd} ${d} ${mon}`;
}

/** Formats "14:00" -> "2:00 PM" */
export function formatDisplayTime(timeStr: string): string {
  if (!isValidTimeStr(timeStr)) return timeStr;
  const [h, m] = timeStr.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

/** Converts a Malaysian wall-clock "YYYY-MM-DD" + "HH:MM" into UTC epoch ms (Asia/Kuala_Lumpur is fixed UTC+8, no DST) */
export function toEpochMY(dateStr: string, timeStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh - 8, mm);
}

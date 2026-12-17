import { pickCourseColor } from "../courseColors";
import { getWeekdayIndex, MY_TIMEZONE, WeekdayIndex } from "../dates";
import { minutesToTime, snapNearest15, timeToMinutes } from "../schedule/time";
import {
  ParsedTimetableClass,
  TimetableParseResult,
} from "../timetable/types";

const BYDAY_MAP: Record<string, WeekdayIndex> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

function unfoldIcsLines(raw: string): string[] {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDateTimeToMY(rawVal: string): {
  date: string;
  time: string;
} | null {
  // Match YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const clean = rawVal.trim();
  const m = clean.match(
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(?:\d{2})?(Z)?$/
  );
  if (!m) return null;
  const [, y, mo, d, hh, mm, isUtc] = m;

  if (isUtc) {
    const dt = new Date(
      Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm))
    );
    const dateParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: MY_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(dt);
    const timeParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: MY_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(dt);

    const yy = dateParts.find((p) => p.type === "year")?.value ?? y;
    const mmo = dateParts.find((p) => p.type === "month")?.value ?? mo;
    const dd = dateParts.find((p) => p.type === "day")?.value ?? d;
    const th = timeParts.find((p) => p.type === "hour")?.value ?? hh;
    const tm = timeParts.find((p) => p.type === "minute")?.value ?? mm;
    return {
      date: `${yy}-${mmo}-${dd}`,
      time: `${th === "24" ? "00" : th}:${tm}`,
    };
  }

  return {
    date: `${y}-${mo}-${d}`,
    time: `${hh}:${mm}`,
  };
}

/**
 * Tier 1a: Deterministic RFC 5545 .ics timetable importer.
 * Collapses semester-long recurring events into unique weekly class slots.
 */
export function parseTimetableIcs(rawIcs: string): TimetableParseResult {
  const lines = unfoldIcsLines(rawIcs);
  const warnings: string[] = [];
  const dedup = new Map<string, ParsedTimetableClass>();

  let inEvent = false;
  let props: Record<string, string> = {};
  let idx = 1;

  for (const line of lines) {
    if (line.toUpperCase() === "BEGIN:VEVENT") {
      inEvent = true;
      props = {};
      continue;
    }
    if (line.toUpperCase() === "END:VEVENT") {
      inEvent = false;
      const summary = unescapeIcsText(props.SUMMARY ?? "");
      const location = unescapeIcsText(props.LOCATION ?? "");
      const dtStart = props.DTSTART ? parseIcsDateTimeToMY(props.DTSTART) : null;
      const dtEnd = props.DTEND ? parseIcsDateTimeToMY(props.DTEND) : null;

      if (summary && dtStart && dtEnd) {
        const startMin = snapNearest15(timeToMinutes(dtStart.time));
        const endMin = snapNearest15(timeToMinutes(dtEnd.time));

        if (endMin > startMin) {
          const days: WeekdayIndex[] = [];
          const rrule = props.RRULE ?? "";
          const byDayMatch = rrule.match(/BYDAY=([A-Z,]+)/i);
          if (byDayMatch) {
            for (const token of byDayMatch[1].toUpperCase().split(",")) {
              const two = token.slice(-2);
              if (BYDAY_MAP[two] !== undefined) {
                days.push(BYDAY_MAP[two]);
              }
            }
          }
          if (days.length === 0) {
            days.push(getWeekdayIndex(dtStart.date));
          }

          const startStr = minutesToTime(startMin);
          const endStr = minutesToTime(endMin);

          for (const day of days) {
            const key = `${day}|${startStr}|${endStr}|${summary.toLowerCase()}`;
            if (!dedup.has(key)) {
              dedup.set(key, {
                id: `ics_cls_${idx++}`,
                name: summary.slice(0, 100),
                day,
                start: startStr,
                end: endStr,
                venue: location ? location.slice(0, 80) : undefined,
                color: pickCourseColor(summary),
                confidence: "high",
              });
            }
          }
        }
      }
      continue;
    }

    if (inEvent) {
      const colonIdx = line.indexOf(":");
      if (colonIdx > 0) {
        const rawKey = line.slice(0, colonIdx).split(";")[0].toUpperCase();
        const rawVal = line.slice(colonIdx + 1);
        props[rawKey] = rawVal;
      }
    }
  }

  const classes = [...dedup.values()].sort((a, b) =>
    a.day === b.day ? a.start.localeCompare(b.start) : a.day - b.day
  );

  if (classes.length === 0) {
    warnings.push("No timed weekly classes found in .ics file.");
  }

  return {
    classes,
    warnings,
    source: "ics",
  };
}

import { extractCourseCode, pickCourseColor } from "../courseColors";
import { WeekdayIndex } from "../dates";
import {
  intervalsOverlap,
  minutesToTime,
  snapNearest15,
  timeToMinutes,
} from "../schedule/time";
import {
  ParsedTimetableClass,
  TimetableParseResult,
} from "../timetable/types";

const DAY_PATTERNS: Array<{ re: RegExp; day: WeekdayIndex }> = [
  { re: /\b(monday|mon|isnin|isn)\b/i, day: 0 },
  { re: /\b(tuesday|tue|tues|selasa|sel)\b/i, day: 1 },
  { re: /\b(wednesday|wed|rabu|rab)\b/i, day: 2 },
  { re: /\b(thursday|thu|thur|thurs|khamis|kha)\b/i, day: 3 },
  { re: /\b(friday|fri|jumaat|jum)\b/i, day: 4 },
  { re: /\b(saturday|sat|sabtu|sab)\b/i, day: 5 },
  { re: /\b(sunday|sun|ahad|ahd)\b/i, day: 6 },
];

export function matchDayOfWeek(text: string): WeekdayIndex | null {
  for (const p of DAY_PATTERNS) {
    if (p.re.test(text)) return p.day;
  }
  return null;
}

function parseSingleClock(
  rawHour: string,
  rawMin: string | undefined,
  meridiem: string | undefined
): number | null {
  let h = Number(rawHour);
  const m = rawMin !== undefined ? Number(rawMin) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || m < 0 || m > 59) return null;

  if (meridiem) {
    const mer = meridiem.toLowerCase();
    if (h < 1 || h > 12) return null;
    if (mer.startsWith("p") && h !== 12) h += 12;
    if (mer.startsWith("a") && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }

  return h * 60 + m;
}

/**
 * Extracts a time range like "08:00 - 10:00", "8.00am - 10.00am", "2:00 PM – 4:00 PM", or "1400-1600".
 */
export function extractTimeRange(text: string): {
  start: string;
  end: string;
  matchedText: string;
} | null {
  // 1) Colon/dot/am-pm range: "8:00 am - 10:00 am", "14.00 - 16.00", "2pm-4pm"
  const stdRe =
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to|hingga)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i;
  const m1 = text.match(stdRe);
  if (m1) {
    const [full, h1, min1, mer1, h2, min2, mer2] = m1;
    // Require either minutes or meridiem on at least one side so "Room 2 - 4" doesn't false-match
    if (min1 !== undefined || min2 !== undefined || mer1 || mer2) {
      let sMin = parseSingleClock(h1, min1, mer1);
      const eMin = parseSingleClock(h2, min2, mer2);
      // Handle "2:00 - 4:00 PM" where start omits PM
      if (
        sMin !== null &&
        eMin !== null &&
        !mer1 &&
        mer2 &&
        mer2.toLowerCase().startsWith("p") &&
        sMin < 12 * 60 &&
        sMin + 12 * 60 < eMin
      ) {
        sMin += 12 * 60;
      }
      // Handle Malaysian 12-hour schedules without AM/PM like "02:00 - 04:00" during daytime
      let adjStart = sMin;
      let adjEnd = eMin;
      if (
        adjStart !== null &&
        adjEnd !== null &&
        !mer1 &&
        !mer2 &&
        adjStart >= 60 &&
        adjStart <= 6 * 60 &&
        adjEnd <= 7 * 60
      ) {
        adjStart += 12 * 60;
        adjEnd += 12 * 60;
      }
      if (adjStart !== null && adjEnd !== null && adjEnd > adjStart) {
        return {
          start: minutesToTime(snapNearest15(adjStart)),
          end: minutesToTime(snapNearest15(adjEnd)),
          matchedText: full,
        };
      }
    }
  }

  // 2) Military 4-digit range: "0800 - 1000" or "1400-1600"
  const milRe = /\b([01]\d|2[0-3])([0-5]\d)\s*(?:-|–|—|to)\s*([01]\d|2[0-3])([0-5]\d)\b/i;
  const m2 = text.match(milRe);
  if (m2) {
    const [full, h1, min1, h2, min2] = m2;
    const sMin = Number(h1) * 60 + Number(min1);
    const eMin = Number(h2) * 60 + Number(min2);
    if (eMin > sMin) {
      return {
        start: minutesToTime(snapNearest15(sMin)),
        end: minutesToTime(snapNearest15(eMin)),
        matchedText: full,
      };
    }
  }

  return null;
}

function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function parseHtmlMatrixOrRows(html: string): ParsedTimetableClass[] {
  const classes: ParsedTimetableClass[] = [];
  const rowMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length === 0) return [];

  const parsedRows = rowMatches.map((rm) => {
    const cellMatches = [
      ...rm[1].matchAll(/<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi),
    ];
    return cellMatches.map((cm) => {
      const attrs = cm[2] ?? "";
      const colspanMatch = attrs.match(/colspan=["']?(\d+)/i);
      return {
        text: stripTags(cm[3] ?? ""),
        colspan: colspanMatch ? Math.max(1, Number(colspanMatch[1])) : 1,
      };
    });
  });

  // Check if header row defines hourly columns (Matrix Timetable Grid!)
  let headerSlots: Array<{ startMin: number; endMin: number }> | null = null;
  for (const row of parsedRows.slice(0, 3)) {
    const slotCols: Array<{ startMin: number; endMin: number }> = [];
    for (const cell of row.slice(1)) {
      const tr = extractTimeRange(cell.text);
      if (tr) {
        slotCols.push({
          startMin: timeToMinutes(tr.start),
          endMin: timeToMinutes(tr.end),
        });
      } else {
        const singleHr = cell.text.match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i);
        if (singleHr) {
          const s = parseSingleClock(singleHr[1], singleHr[2], singleHr[3]);
          if (s !== null) {
            slotCols.push({ startMin: s, endMin: s + 60 });
          }
        }
      }
    }
    if (slotCols.length >= 4) {
      headerSlots = slotCols;
      break;
    }
  }

  let seq = 1;
  if (headerSlots) {
    // Parse Matrix Grid (Row = Day, Columns = Time Slots with colspan!)
    for (const row of parsedRows) {
      if (row.length < 2) continue;
      const day = matchDayOfWeek(row[0].text);
      if (day === null) continue;

      let colCursor = 0;
      for (const cell of row.slice(1)) {
        const startSlot = headerSlots[colCursor];
        const endSlot =
          headerSlots[Math.min(headerSlots.length - 1, colCursor + cell.colspan - 1)];
        colCursor += cell.colspan;

        const clean = cell.text.trim();
        if (!clean || clean === "-" || clean.length < 3) continue;

        if (startSlot && endSlot) {
          const code = extractCourseCode(clean);
          classes.push({
            id: `html_grid_${seq++}`,
            code,
            name: clean.slice(0, 100),
            day,
            start: minutesToTime(snapNearest15(startSlot.startMin)),
            end: minutesToTime(snapNearest15(endSlot.endMin)),
            color: pickCourseColor(clean),
            confidence: "high",
          });
        }
      }
    }
    if (classes.length > 0) return classes;
  }

  // Otherwise treat each <tr> as a List table row
  for (const row of parsedRows) {
    const joined = row.map((c) => c.text).filter(Boolean).join(" | ");
    const parsedLine = parseSinglePortalLine(joined, seq);
    if (parsedLine) {
      classes.push(parsedLine);
      seq++;
    }
  }
  return classes;
}

function parseSinglePortalLine(
  line: string,
  seq: number
): ParsedTimetableClass | null {
  const day = matchDayOfWeek(line);
  const tr = extractTimeRange(line);
  if (day === null || !tr) return null;

  // Strip matched day token and time range from line to isolate course title + venue
  let remainder = line.replace(tr.matchedText, " ");
  for (const p of DAY_PATTERNS) {
    remainder = remainder.replace(p.re, " ");
  }
  remainder = remainder
    .replace(/[|\t]+/g, " · ")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/^[\s·,-]+|[\s·,-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!remainder) return null;

  // Check if there is a trailing venue segment after "·" or "@"
  let name = remainder;
  let venue: string | undefined;
  const parts = remainder
    .split(/\s*(?:·|@)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (last.length <= 35 && !/^[A-Z]{2,5}\s?\d{3,4}$/i.test(last)) {
      venue = last;
      name = parts.slice(0, -1).join(" ");
    } else {
      name = parts.join(" ");
    }
  }

  if (name.length < 2) return null;

  return {
    id: `txt_cls_${seq}`,
    code: extractCourseCode(name),
    name: name.slice(0, 100),
    day,
    start: tr.start,
    end: tr.end,
    venue,
    color: pickCourseColor(name),
    confidence: "high",
  };
}

/**
 * Tier 1b: Deterministic Malaysian University Portal HTML & Text Parser.
 * Zero network calls, instant preview, handles EN + BM days, list & matrix tables, and military times.
 */
export function parseTimetablePortalInput(params: {
  plainText: string;
  htmlText?: string;
}): TimetableParseResult {
  const { plainText, htmlText } = params;
  const warnings: string[] = [];

  if (/odd\s*week|even\s*week|alternating|minggu\s*ganjil|minggu\s*genap/i.test(plainText)) {
    warnings.push(
      "Alternating (odd/even week) labs detected — verify whether those slots run every week."
    );
  }

  let extracted: ParsedTimetableClass[] = [];

  if (htmlText && /<table/i.test(htmlText)) {
    extracted = parseHtmlMatrixOrRows(htmlText);
  }

  if (extracted.length === 0) {
    const lines = plainText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    let seq = 1;
    let stickyCourseHeader: string | null = null;

    for (const line of lines) {
      const direct = parseSinglePortalLine(line, seq);
      if (direct) {
        // If line only had venue/group (no course code) and previous line was a course header, prepend it
        if (
          stickyCourseHeader &&
          !/[A-Z]{2,5}\s?\d{3,4}/i.test(direct.name)
        ) {
          const combined = `${stickyCourseHeader} (${direct.name})`.slice(0, 100);
          direct.name = combined;
          direct.code = extractCourseCode(combined);
          direct.color = pickCourseColor(combined);
        }
        extracted.push(direct);
        seq++;
        continue;
      }

      // Track standalone course heading lines like "CSC302 - SOFTWARE ENGINEERING"
      if (
        /^[A-Z]{2,5}\s?\d{3,4}[A-Z]?\b/i.test(line) &&
        matchDayOfWeek(line) === null &&
        extractTimeRange(line) === null
      ) {
        stickyCourseHeader = line.slice(0, 80);
      }
    }
  }

  // Deduplicate identical (day, start, end, name)
  const dedup = new Map<string, ParsedTimetableClass>();
  for (const c of extracted) {
    const key = `${c.day}|${c.start}|${c.end}|${c.name.toLowerCase()}`;
    if (!dedup.has(key)) {
      dedup.set(key, { ...c });
    }
  }

  const classes = [...dedup.values()].sort((a, b) =>
    a.day === b.day ? a.start.localeCompare(b.start) : a.day - b.day
  );

  // Flag overlapping classes on the same day for human review
  for (let i = 0; i < classes.length; i++) {
    for (let j = i + 1; j < classes.length; j++) {
      if (
        classes[i].day === classes[j].day &&
        intervalsOverlap(
          {
            startMin: timeToMinutes(classes[i].start),
            endMin: timeToMinutes(classes[i].end),
          },
          {
            startMin: timeToMinutes(classes[j].start),
            endMin: timeToMinutes(classes[j].end),
          }
        )
      ) {
        classes[i].confidence = "review";
        classes[j].confidence = "review";
      }
    }
  }

  if (classes.some((c) => c.confidence === "review")) {
    warnings.push(
      "Overlapping class slots highlighted in Amber — double-check tutorial/lab groups."
    );
  }

  return {
    classes,
    warnings,
    source: "deterministic",
  };
}

export const SAMPLE_PORTAL_PASTE = `CSC302 Software Engineering | Monday | 09:00 - 11:00 | DK2
STA204 Applied Statistics | Selasa | 10.00am - 12.00pm | Lecture Hall A
CSC302 Software Engineering | Thursday | 0900 - 1100 | Lecture Hall B
STA204 Applied Statistics Lab | Jumaat | 08:30 - 10:00 | Lab 3
MGT210 Technology Ethics | Friday | 2:30 PM - 4:30 PM | Tutorial Room 5`;

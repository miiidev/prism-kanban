import { PlanRecord } from "../schedule/types";

function escapeIcsValue(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Folds an RFC 5545 content line at 75 UTF-8 octets using CRLF + single space.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const limit = chunks.length === 0 ? 75 : 74; // continuation line has leading space
    if (currentBytes + chBytes > limit) {
      chunks.push(chunks.length === 0 ? current : ` ${current}`);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) {
    chunks.push(chunks.length === 0 ? current : ` ${current}`);
  }
  return chunks.join("\r\n");
}

function toIcsLocalDateTime(dateStr: string, timeStr: string): string {
  return `${dateStr.replaceAll("-", "")}T${timeStr.replaceAll(":", "")}00`;
}

function toIcsUtcStamp(isoStr: string = new Date().toISOString()): string {
  return isoStr.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Exports one or more PlanRecords into a standards-compliant RFC 5545 .ics calendar string
 * anchored to Asia/Kuala_Lumpur.
 */
export function exportPlansToIcs(
  plans: PlanRecord[],
  stampIso: string = new Date().toISOString()
): string {
  const dtStamp = toIcsUtcStamp(stampIso);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Prism Kanban//Student Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Prism Kanban Study Schedule",
    "X-WR-TIMEZONE:Asia/Kuala_Lumpur",
  ];

  for (const plan of plans) {
    const label = plan.data.shortLabel ?? plan.title;

    // 1. Study sessions
    for (const step of plan.data.steps) {
      for (const sess of step.sessions) {
        const uid = `${plan.id}-${step.id}-${sess.id}@lapang.app`;
        const summary = `${sess.done ? "[Done] " : ""}${label}: ${step.title}`;
        const descParts = [
          `Assignment: ${plan.title}`,
          step.linked_criterion ? `Rubric: ${step.linked_criterion}` : null,
          step.owner ? `Owner: ${step.owner}` : null,
        ].filter(Boolean) as string[];

        lines.push("BEGIN:VEVENT");
        lines.push(`UID:${escapeIcsValue(uid)}`);
        lines.push(`DTSTAMP:${dtStamp}`);
        lines.push(
          `DTSTART;TZID=Asia/Kuala_Lumpur:${toIcsLocalDateTime(sess.date, sess.start)}`
        );
        lines.push(
          `DTEND;TZID=Asia/Kuala_Lumpur:${toIcsLocalDateTime(sess.date, sess.end)}`
        );
        lines.push(`SUMMARY:${escapeIcsValue(summary)}`);
        lines.push(`DESCRIPTION:${escapeIcsValue(descParts.join("\n"))}`);
        lines.push("END:VEVENT");
      }
    }

    // 2. Deliverable deadline markers
    for (const del of plan.data.deliverables) {
      if (!del.due_date) continue;
      const dueTime = del.due_time ?? "17:00";
      const uid = `${plan.id}-due-${del.id}@lapang.app`;
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${escapeIcsValue(uid)}`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(
        `DTSTART;TZID=Asia/Kuala_Lumpur:${toIcsLocalDateTime(del.due_date, dueTime)}`
      );
      lines.push(
        `DTEND;TZID=Asia/Kuala_Lumpur:${toIcsLocalDateTime(del.due_date, dueTime)}`
      );
      lines.push(
        `SUMMARY:${escapeIcsValue(`DUE: ${label} — ${del.name}`)}`
      );
      lines.push("END:VEVENT");
    }
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

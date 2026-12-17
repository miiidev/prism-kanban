import { describe, expect, it } from "vitest";
import type { FolderNode, Task } from "../../../types";
import { exportPlansToIcs } from "../calendar/ics";
import { getMalaysianHolidayName } from "../holidays/malaysia";
import { reshuffleAllPlans } from "../schedule/multiPlan";
import { findMissedSessions } from "../schedule/missed";
import { rankQuickPicks } from "../schedule/quickPick";
import { parseTimetableIcs } from "../timetable/parseIcs";
import { parseTimetablePortalInput, SAMPLE_PORTAL_PASTE } from "../timetable/parseText";
import { buildWhatsAppSummary } from "../whatsappSummary";
import { DEFAULT_TIMETABLE, lapangPlansToSessions, prismToLapangPlans } from "../bridge";
import { toEpochMY } from "../dates";
import { DEFAULT_PREFS, mergePrefs, parsePrefs } from "../../prefs";
import { computeReminders, isWithinQuietHours } from "../../reminders/plan";

describe("Lapang pure-TS engines & Prism bridge", () => {
  it("parses Malaysian portal paste with EN & BM days and military times", () => {
    const res = parseTimetablePortalInput({ plainText: SAMPLE_PORTAL_PASTE });
    expect(res.classes.length).toBe(5);
    expect(res.classes[0].code).toBe("CSC302");
    expect(res.classes[1].day).toBe(1); // Selasa
  });

  it("parses RFC 5545 .ics timetable events", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "SUMMARY:CSC302 Lecture",
      "DTSTART:20261207T090000",
      "DTEND:20261207T110000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO",
      "LOCATION:DK2",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const res = parseTimetableIcs(ics);
    expect(res.classes.length).toBe(1);
    expect(res.classes[0].day).toBe(0);
    expect(res.classes[0].start).toBe("09:00");
    expect(res.classes[0].end).toBe("11:00");
  });

  it("reshuffles Prism assignments & tasks into collision-free sessions", () => {
    const tree: FolderNode[] = [
      {
        id: "c1",
        parent_id: null,
        name: "Data Structures",
        kind: "course",
        due_date: null,
        summary: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00Z",
        total_tasks: 2,
        done_tasks: 0,
        active_assignments: 1,
        next_due_date: "2026-12-22",
        children: [
          {
            id: "t1",
            parent_id: "c1",
            name: "Trees",
            kind: "topic",
            due_date: null,
            summary: null,
            sort_order: 0,
            created_at: "2026-12-01T00:00:00Z",
            total_tasks: 2,
            done_tasks: 0,
            active_assignments: 1,
            next_due_date: "2026-12-22",
            children: [
              {
                id: "a1",
                parent_id: "t1",
                name: "Lab 2: BST",
                kind: "assignment",
                due_date: "2026-12-22",
                summary: "Implement BST",
                sort_order: 0,
                created_at: "2026-12-01T00:00:00Z",
                total_tasks: 2,
                done_tasks: 0,
                active_assignments: 1,
                next_due_date: "2026-12-22",
                children: [],
              },
            ],
          },
        ],
      },
    ];

    const tasks: Task[] = [
      {
        id: "task1",
        folder_id: "a1",
        column_id: "col_todo",
        title: "Implement insert & delete",
        priority: "High",
        due_date: "2026-12-21",
        notes: null,
        source_timestamp: null,
        source_file: null,
        source_quote: null,
        sort_order: 0,
        created_at: "2026-12-01T00:00:00Z",
        estimated_minutes: 60,
        origin_path: null,
        column_name: "To Do",
      },
      {
        id: "task2",
        folder_id: "a1",
        column_id: "col_todo",
        title: "Write edge-case tests",
        priority: "Medium",
        due_date: "2026-12-22",
        notes: null,
        source_timestamp: null,
        source_file: null,
        source_quote: null,
        sort_order: 1,
        created_at: "2026-12-01T00:00:00Z",
        estimated_minutes: 45,
        origin_path: null,
        column_name: "To Do",
      },
    ];

    const plans = prismToLapangPlans(tree, tasks, []);
    const reshuffled = reshuffleAllPlans({
      plans,
      timetable: DEFAULT_TIMETABLE,
      today: "2026-12-17",
      now: "09:00",
    });
    expect(reshuffled.totalScheduledHours).toBeGreaterThan(0);

    const sessions = lapangPlansToSessions(reshuffled.plans);
    expect(sessions.length).toBeGreaterThan(0);

    const picks = rankQuickPicks({
      plans: reshuffled.plans,
      minutes: 90,
      today: "2026-12-17",
      now: "09:00",
    });
    expect(picks.length).toBeGreaterThan(0);

    const ics = exportPlansToIcs(reshuffled.plans, "2026-12-17T00:00:00.000Z");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("Lab 2: BST");

    const wa = buildWhatsAppSummary(reshuffled.plans[0], "2026-12-17");
    expect(wa).toContain("*Lab 2: BST*");
    expect(wa).toContain("_Planned with Prism Kanban_");

    const missed = findMissedSessions({
      plans: reshuffled.plans,
      today: "2026-12-25",
      now: "23:59",
    });
    expect(missed.length).toBeGreaterThan(0);
    expect(getMalaysianHolidayName("2026-12-25")).toBe("Christmas Day");
  });

  it("parses and merges device preferences safely", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{broken-json")).toEqual(DEFAULT_PREFS);

    const partial = parsePrefs(JSON.stringify({ theme: "dark", reminders: { enabled: true } }));
    expect(partial.theme).toBe("dark");
    expect(partial.reminders.enabled).toBe(true);
    expect(partial.reminders.leadMinutes).toBe(10);

    const patched = mergePrefs(partial, { focus: { vibrate: false } });
    expect(patched.focus.vibrate).toBe(false);
    expect(patched.focus.wakeLock).toBe(true);
  });

  it("evaluates quiet hours across overnight wrap and schedules reminders", () => {
    expect(isWithinQuietHours("23:30", "23:00", "07:00")).toBe(true);
    expect(isWithinQuietHours("06:15", "23:00", "07:00")).toBe(true);
    expect(isWithinQuietHours("14:00", "23:00", "07:00")).toBe(false);
    expect(isWithinQuietHours("13:30", "13:00", "14:00")).toBe(true);

    const plans = [
      {
        id: "p1",
        title: "CSC253",
        rev: 1,
        createdAt: "2026-12-17T00:00:00Z",
        updatedAt: "2026-12-17T00:00:00Z",
        data: {
          version: 1 as const,
          source: "manual" as const,
          model: null,
          shortLabel: "CSC253",
          color: "teal" as const,
          deliverables: [
            {
              id: "d1",
              name: "Lab 2",
              due_date: "2026-12-20",
              due_time: null,
              due_date_assumed: false,
              date_confirmed: true,
              weight_percent: 20,
            },
          ],
          rubric: [],
          format_requirements: { word_count: null, citation_style: null, other: null },
          warnings: [],
          settings: { bufferDays: 1 },
          steps: [
            {
              id: "s1",
              title: "Implement BST",
              order: 0,
              est_hours: 1,
              linked_criterion: null,
              deliverable_id: "d1",
              uncertain: false,
              done: false,
              unscheduled_hours: 0,
              sessions: [
                {
                  id: "sess1",
                  date: "2026-12-17",
                  start: "14:00",
                  end: "15:00",
                  done: false,
                },
                {
                  id: "sessQuiet",
                  date: "2026-12-17",
                  start: "23:30",
                  end: "23:55",
                  done: false,
                },
              ],
            },
          ],
        },
      },
    ];

    const prefs = mergePrefs(DEFAULT_PREFS, {
      reminders: { enabled: true, leadMinutes: 10, gapAlerts: true, morningPlan: false },
    });

    const reminders = computeReminders({
      plans,
      timetable: DEFAULT_TIMETABLE,
      prefs,
      nowMs: toEpochMY("2026-12-17", "13:30"),
      horizonMs: 12 * 60 * 60 * 1000,
    });

    const sessionAlerts = reminders.filter((r) => r.kind === "session");
    expect(sessionAlerts.some((r) => r.url.includes("sess1"))).toBe(true);
    expect(sessionAlerts.some((r) => r.url.includes("sessQuiet"))).toBe(false);
    expect(reminders.some((r) => r.kind === "gap")).toBe(true);
  });
});

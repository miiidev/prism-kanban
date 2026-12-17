import type { ExtractionDraft, FolderNode, ScheduledSession, Task } from "../../types";
import { pickCourseColor } from "./courseColors";
import type { PlanRecord, PlanStep, StudySession, TimetableData } from "./schedule/types";

export const DEFAULT_TIMETABLE: TimetableData = {
  version: 1,
  skipped: false,
  studyWindow: { start: "08:00", end: "22:00" },
  maxHoursPerDay: 4,
  breakMinutes: 15,
  preferredTime: "evening",
  skipMalaysianHolidays: true,
  classes: [
    {
      id: "cls_1",
      day: 0,
      start: "09:00",
      end: "11:00",
      name: "CS201 Data Structures",
      venue: "DK2",
      color: "teal",
    },
    {
      id: "cls_2",
      day: 1,
      start: "10:00",
      end: "12:00",
      name: "OS301 Operating Systems",
      venue: "Lecture Hall A",
      color: "ocean",
    },
    {
      id: "cls_3",
      day: 2,
      start: "14:00",
      end: "16:00",
      name: "CN210 Computer Networks",
      venue: "Lab 3",
      color: "plum",
    },
    {
      id: "cls_4",
      day: 4,
      start: "09:00",
      end: "11:00",
      name: "MA204 Linear Algebra",
      venue: "Tutorial Room 2",
      color: "emerald",
    },
  ],
  daysOff: [],
  busy: [],
  cancelledClasses: [],
};

export function parseTimetableJson(raw: string | null | undefined): TimetableData {
  if (!raw) return DEFAULT_TIMETABLE;
  try {
    const parsed = JSON.parse(raw) as Partial<TimetableData>;
    return {
      ...DEFAULT_TIMETABLE,
      ...parsed,
      studyWindow: parsed.studyWindow ?? DEFAULT_TIMETABLE.studyWindow,
      classes: Array.isArray(parsed.classes) ? parsed.classes : DEFAULT_TIMETABLE.classes,
      daysOff: Array.isArray(parsed.daysOff) ? parsed.daysOff : [],
      busy: Array.isArray(parsed.busy) ? parsed.busy : [],
      cancelledClasses: Array.isArray(parsed.cancelledClasses) ? parsed.cancelledClasses : [],
    };
  } catch {
    return DEFAULT_TIMETABLE;
  }
}

interface AssignmentMeta {
  folder: FolderNode;
  courseName: string;
}

function collectAssignments(
  nodes: FolderNode[],
  courseName = "",
  out: AssignmentMeta[] = []
): AssignmentMeta[] {
  for (const node of nodes) {
    const nextCourse = node.kind === "course" ? node.name : courseName;
    if (node.kind === "assignment") {
      out.push({ folder: node, courseName: nextCourse || "General" });
    }
    if (node.children?.length) {
      collectAssignments(node.children, nextCourse, out);
    }
  }
  return out;
}

export function prismToLapangPlans(
  tree: FolderNode[],
  tasks: Task[],
  sessions: ScheduledSession[]
): PlanRecord[] {
  const assignments = collectAssignments(tree);
  const sessionsByTask = new Map<string, StudySession[]>();

  for (const s of sessions) {
    const list = sessionsByTask.get(s.task_id) ?? [];
    list.push({
      id: s.id,
      date: s.date,
      start: s.start_time,
      end: s.end_time,
      done: s.status === "done",
    });
    sessionsByTask.set(s.task_id, list);
  }

  const tasksByFolder = new Map<string, Task[]>();
  for (const t of tasks) {
    const list = tasksByFolder.get(t.folder_id) ?? [];
    list.push(t);
    tasksByFolder.set(t.folder_id, list);
  }

  return assignments.map(({ folder, courseName }) => {
    const folderTasks = [...(tasksByFolder.get(folder.id) ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order
    );
    const fallbackDue = folder.due_date ?? folderTasks.find((t) => t.due_date)?.due_date ?? null;
    const delId = fallbackDue ? `del_${folder.id}` : null;

    const steps: PlanStep[] = folderTasks.map((t, idx) => {
      const estHours = Math.max(0.25, Math.round(((t.estimated_minutes || 45) / 60) * 100) / 100);
      const isDone = (t.column_name ?? "").toLowerCase() === "done";
      return {
        id: t.id,
        order: idx + 1,
        title: t.title,
        est_hours: estHours,
        done: isDone,
        sessions: sessionsByTask.get(t.id) ?? [],
        unscheduled_hours: 0,
        linked_criterion: t.notes ? t.notes.slice(0, 300) : null,
        deliverable_id: delId,
        uncertain: false,
      };
    });

    return {
      id: folder.id,
      title: folder.name,
      createdAt: folder.created_at,
      updatedAt: folder.updated_at ?? folder.created_at,
      rev: folder.rev ?? 1,
      data: {
        version: 1,
        source: "manual",
        model: null,
        shortLabel: courseName.slice(0, 16),
        color: pickCourseColor(courseName),
        deliverables: fallbackDue && delId
          ? [
              {
                id: delId,
                name: folder.name,
                due_date: fallbackDue,
                due_time: "23:59",
                due_date_assumed: false,
                date_confirmed: true,
                weight_percent: null,
              },
            ]
          : [],
        rubric: [],
        format_requirements: {
          word_count: null,
          citation_style: null,
          other: folder.summary ?? null,
        },
        warnings: [],
        steps,
        settings: {
          bufferDays: 1,
        },
      },
    };
  });
}

export function lapangPlansToSessions(plans: PlanRecord[]): ScheduledSession[] {
  const now = new Date().toISOString();
  const out: ScheduledSession[] = [];
  for (const plan of plans) {
    for (const step of plan.data.steps) {
      for (const s of step.sessions) {
        out.push({
          id: s.id,
          task_id: step.id,
          date: s.date,
          start_time: s.start,
          end_time: s.end,
          status: s.done ? "done" : "planned",
          updated_at: now,
          rev: 1,
        });
      }
    }
  }
  return out;
}

export function parseLapangBackupJson(rawJson: string): {
  drafts: ExtractionDraft[];
  timetable: TimetableData | null;
} {
  const parsed = JSON.parse(rawJson) as {
    plans?: Array<{
      title?: string;
      data?: {
        shortLabel?: string;
        deliverables?: Array<{ due_date?: string | null; submission_note?: string }>;
        steps?: Array<{
          title?: string;
          done?: boolean;
          linked_criterion?: string;
          est_hours?: number;
        }>;
      };
    }>;
    timetable?: TimetableData | null;
  };

  const drafts: ExtractionDraft[] = (parsed.plans ?? []).map((p) => {
    const due = p.data?.deliverables?.[0]?.due_date ?? null;
    const summary = p.data?.deliverables?.[0]?.submission_note ?? null;
    return {
      course_name: p.data?.shortLabel || "Imported from Lapang",
      topic_name: "General",
      matched_course_id: null,
      matched_topic_id: null,
      source_file: "Lapang Backup (.json)",
      assignment: {
        title: p.title || "Untitled Assignment",
        due_date: due,
        summary,
      },
      tasks: (p.data?.steps ?? []).map((s) => ({
        title: s.title || "Study step",
        priority: "Medium",
        status: s.done ? "Done" : "To Do",
        due_date: due,
        source_timestamp: null,
        source_quote: null,
        notes: s.linked_criterion ?? null,
      })),
    };
  });

  return {
    drafts,
    timetable: parsed.timetable ?? null,
  };
}

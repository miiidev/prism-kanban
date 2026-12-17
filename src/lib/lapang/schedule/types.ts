import { z } from "zod";
import { COURSE_COLOR_KEYS } from "../courseColors";
import { isValidDateStr, isValidTimeStr } from "../dates";

export const DateStringSchema = z
  .string()
  .refine(isValidDateStr, { message: "Expected YYYY-MM-DD valid calendar date" });

export const TimeStringSchema = z
  .string()
  .refine(isValidTimeStr, { message: "Expected HH:MM 24-hour time" });

export const CourseColorKeySchema = z.enum(COURSE_COLOR_KEYS);

export const WeekdaySchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);

export const BreakMinutesSchema = z.union([
  z.literal(0),
  z.literal(10),
  z.literal(15),
  z.literal(30),
]);

export const PreferredTimeSchema = z
  .enum(["morning", "afternoon", "evening"])
  .nullable();

export const ClassBlockSchema = z.object({
  id: z.string().min(1).max(64),
  day: WeekdaySchema,
  start: TimeStringSchema,
  end: TimeStringSchema,
  name: z.string().trim().min(1).max(100),
  venue: z.string().trim().max(80).optional(),
  color: CourseColorKeySchema.optional(),
});

export const BusyBlockSchema = z.object({
  id: z.string().min(1).max(64),
  date: DateStringSchema,
  start: TimeStringSchema.nullable(),
  end: TimeStringSchema.nullable(),
  note: z.string().trim().max(200),
});

export const TimetableDataSchema = z.object({
  version: z.literal(1),
  skipped: z.boolean().default(false),
  studyWindow: z.object({
    start: TimeStringSchema,
    end: TimeStringSchema,
  }),
  maxHoursPerDay: z.number().min(0.5).max(12),
  breakMinutes: BreakMinutesSchema.default(15),
  preferredTime: PreferredTimeSchema.default(null),
  skipMalaysianHolidays: z.boolean().default(true),
  classes: z.array(ClassBlockSchema).default([]),
  daysOff: z.array(DateStringSchema).default([]),
  busy: z.array(BusyBlockSchema).default([]),
  cancelledClasses: z
    .array(
      z.object({
        date: DateStringSchema,
        classId: z.string().min(1).max(64),
      })
    )
    .default([]),
});

export type ClassBlock = z.infer<typeof ClassBlockSchema>;
export type BusyBlock = z.infer<typeof BusyBlockSchema>;
export type TimetableData = z.infer<typeof TimetableDataSchema>;

export const DEFAULT_TIMETABLE_DATA: TimetableData = {
  version: 1,
  skipped: false,
  studyWindow: { start: "08:00", end: "22:30" },
  maxHoursPerDay: 4,
  breakMinutes: 15,
  preferredTime: null,
  skipMalaysianHolidays: true,
  classes: [],
  daysOff: [],
  busy: [],
  cancelledClasses: [],
};

export const DeliverableSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(300),
  due_date: DateStringSchema.nullable(),
  due_time: TimeStringSchema.nullable(),
  due_date_assumed: z.boolean().default(false),
  date_confirmed: z.boolean().default(false),
  weight_percent: z.number().min(0).max(100).nullable().default(null),
});

export const RubricItemSchema = z.object({
  criterion: z.string().trim().min(1).max(300),
  weight_percent: z.number().min(0).max(100).nullable().default(null),
  source_quote: z.string().trim().max(600),
  quote_unverified: z.boolean().optional(),
});

export const FormatRequirementsSchema = z.object({
  word_count: z.string().trim().max(200).nullable().default(null),
  citation_style: z.string().trim().max(200).nullable().default(null),
  other: z.string().trim().max(400).nullable().default(null),
});

export const StudySessionSchema = z.object({
  id: z.string().min(1).max(64),
  date: DateStringSchema,
  start: TimeStringSchema,
  end: TimeStringSchema,
  done: z.boolean().default(false),
});

export const PlanStepSchema = z.object({
  id: z.string().min(1).max(64),
  order: z.number().int().min(0),
  title: z.string().trim().min(1).max(300),
  est_hours: z.number().gt(0).max(100),
  linked_criterion: z.string().trim().max(300).nullable().default(null),
  deliverable_id: z.string().max(64).nullable().default(null),
  uncertain: z.boolean().default(false),
  done: z.boolean().default(false),
  sessions: z.array(StudySessionSchema).default([]),
  unscheduled_hours: z.number().min(0).default(0),
  owner: z.string().trim().max(40).optional(),
});

export const PlanDataSchema = z.object({
  version: z.literal(1),
  source: z.enum(["ai", "manual"]),
  model: z.string().max(120).nullable().default(null),
  deliverables: z.array(DeliverableSchema).default([]),
  rubric: z.array(RubricItemSchema).default([]),
  format_requirements: FormatRequirementsSchema.default({
    word_count: null,
    citation_style: null,
    other: null,
  }),
  warnings: z.array(z.string().max(400)).default([]),
  steps: z.array(PlanStepSchema).default([]),
  settings: z
    .object({
      bufferDays: z.number().int().min(0).max(7).default(1),
    })
    .default({ bufferDays: 1 }),
  color: CourseColorKeySchema.optional(),
  shortLabel: z.string().trim().min(1).max(16).optional(),
});

export type Deliverable = z.infer<typeof DeliverableSchema>;
export type RubricItem = z.infer<typeof RubricItemSchema>;
export type StudySession = z.infer<typeof StudySessionSchema>;
export type PlanStep = z.infer<typeof PlanStepSchema>;
export type PlanData = z.infer<typeof PlanDataSchema>;

/**
 * Envelope matching public.plans table row (id, title, data jsonb, rev, created_at, updated_at).
 */
export const PlanRecordSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  data: PlanDataSchema,
  rev: z.number().int().min(1).default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type PlanRecord = z.infer<typeof PlanRecordSchema>;

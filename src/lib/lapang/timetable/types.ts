import { CourseColorKey } from "../courseColors";
import { WeekdayIndex } from "../dates";

export interface ParsedTimetableClass {
  id: string;
  code?: string;
  name: string;
  day: WeekdayIndex;
  start: string; // HH:MM
  end: string; // HH:MM
  venue?: string;
  color: CourseColorKey;
  confidence: "high" | "review";
}

export interface TimetableParseResult {
  classes: ParsedTimetableClass[];
  warnings: string[];
  source: "ics" | "deterministic" | "ai";
}

export const COURSE_COLOR_KEYS = [
  "teal",
  "ocean",
  "plum",
  "emerald",
  "rose",
  "indigo",
  "cocoa",
  "slate",
] as const;

export type CourseColorKey = (typeof COURSE_COLOR_KEYS)[number];

export interface CourseColorToken {
  key: CourseColorKey;
  label: string;
  dot: string;
  bg: string;
  border: string;
  ink: string;
}

/**
 * 8 Modern Flat course palettes (excludes Amber & Red, which are reserved strictly for Urgency & Danger).
 * Values are CSS variables defined in globals.css so every palette adapts to light & dark mode.
 */
export const COURSE_COLORS: Record<CourseColorKey, CourseColorToken> = {
  teal: {
    key: "teal",
    label: "Deep Teal",
    dot: "var(--course-teal-dot)",
    bg: "var(--course-teal-bg)",
    border: "var(--course-teal-border)",
    ink: "var(--course-teal-ink)",
  },
  ocean: {
    key: "ocean",
    label: "Ocean",
    dot: "var(--course-ocean-dot)",
    bg: "var(--course-ocean-bg)",
    border: "var(--course-ocean-border)",
    ink: "var(--course-ocean-ink)",
  },
  plum: {
    key: "plum",
    label: "Plum",
    dot: "var(--course-plum-dot)",
    bg: "var(--course-plum-bg)",
    border: "var(--course-plum-border)",
    ink: "var(--course-plum-ink)",
  },
  emerald: {
    key: "emerald",
    label: "Emerald",
    dot: "var(--course-emerald-dot)",
    bg: "var(--course-emerald-bg)",
    border: "var(--course-emerald-border)",
    ink: "var(--course-emerald-ink)",
  },
  rose: {
    key: "rose",
    label: "Rose",
    dot: "var(--course-rose-dot)",
    bg: "var(--course-rose-bg)",
    border: "var(--course-rose-border)",
    ink: "var(--course-rose-ink)",
  },
  indigo: {
    key: "indigo",
    label: "Indigo",
    dot: "var(--course-indigo-dot)",
    bg: "var(--course-indigo-bg)",
    border: "var(--course-indigo-border)",
    ink: "var(--course-indigo-ink)",
  },
  cocoa: {
    key: "cocoa",
    label: "Cocoa",
    dot: "var(--course-cocoa-dot)",
    bg: "var(--course-cocoa-bg)",
    border: "var(--course-cocoa-border)",
    ink: "var(--course-cocoa-ink)",
  },
  slate: {
    key: "slate",
    label: "Slate",
    dot: "var(--course-slate-dot)",
    bg: "var(--course-slate-bg)",
    border: "var(--course-slate-border)",
    ink: "var(--course-slate-ink)",
  },
};

/** Extracts normalized Malaysian course code prefix like "CSC302" from "CSC 302 Software Eng" */
export function extractCourseCode(name: string): string {
  const match = name.trim().toUpperCase().match(/^([A-Z]{2,5})\s?(\d{3,4}[A-Z]?)/);
  if (match) return `${match[1]}${match[2]}`;
  return name.trim().toUpperCase().slice(0, 12);
}

/** Deterministically picks a flat course color from a course code/title so lectures & labs share hues */
export function pickCourseColor(nameOrCode: string): CourseColorKey {
  const key = extractCourseCode(nameOrCode);
  if (!key) return "teal";
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return COURSE_COLOR_KEYS[hash % COURSE_COLOR_KEYS.length];
}

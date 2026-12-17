import { useSyncExternalStore } from "react";
import { z } from "zod";
import type { ThemeMode } from "../types";

export const PREFS_STORAGE_KEY = "prism:v1:prefs";
export const PREFS_CHANGE_EVENT = "prism:prefs-change";

export const ThemePrefSchema = z.enum(["light", "dark", "system"]);
export type ThemePref = z.infer<typeof ThemePrefSchema>;

export const LEAD_MINUTE_OPTIONS = [5, 10, 15] as const;

const TimeStringSchema = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/);

export const PrefsSchema = z.object({
  theme: ThemePrefSchema,
  reminders: z.object({
    enabled: z.boolean(),
    leadMinutes: z.union([z.literal(5), z.literal(10), z.literal(15)]),
    gapAlerts: z.boolean(),
    morningPlan: z.boolean(),
    quietStart: TimeStringSchema,
    quietEnd: TimeStringSchema,
  }),
  focus: z.object({
    wakeLock: z.boolean(),
    chime: z.boolean(),
    vibrate: z.boolean(),
  }),
});

export type Prefs = z.infer<typeof PrefsSchema>;

export const DEFAULT_PREFS: Prefs = {
  theme: "system",
  reminders: {
    enabled: false,
    leadMinutes: 10,
    gapAlerts: true,
    morningPlan: false,
    quietStart: "23:00",
    quietEnd: "07:00",
  },
  focus: {
    wakeLock: true,
    chime: true,
    vibrate: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses stored prefs JSON, filling missing fields from defaults; invalid input resets safely. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFS;
  }
  if (!isRecord(json)) return DEFAULT_PREFS;

  const merged = {
    ...DEFAULT_PREFS,
    ...json,
    reminders: {
      ...DEFAULT_PREFS.reminders,
      ...(isRecord(json.reminders) ? json.reminders : {}),
    },
    focus: {
      ...DEFAULT_PREFS.focus,
      ...(isRecord(json.focus) ? json.focus : {}),
    },
  };

  const result = PrefsSchema.safeParse(merged);
  return result.success ? result.data : DEFAULT_PREFS;
}

let cachedRaw: string | null | undefined;
let cachedPrefs: Prefs = DEFAULT_PREFS;

/** Reads prefs from localStorage, returning a referentially stable object when unchanged. */
export function readPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
  } catch {
    return DEFAULT_PREFS;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPrefs = parsePrefs(raw);
  }
  return cachedPrefs;
}

export type PrefsPatch = {
  theme?: ThemePref;
  reminders?: Partial<Prefs["reminders"]>;
  focus?: Partial<Prefs["focus"]>;
};

/** Returns a new prefs object with the patch applied (no mutation). */
export function mergePrefs(base: Prefs, patch: PrefsPatch): Prefs {
  return {
    ...base,
    ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
    reminders: { ...base.reminders, ...(patch.reminders ?? {}) },
    focus: { ...base.focus, ...(patch.focus ?? {}) },
  };
}

/** Persists a prefs patch to localStorage and notifies subscribed React hooks. */
export function updatePrefs(patch: PrefsPatch): Prefs {
  const next = mergePrefs(readPrefs(), patch);
  const serialized = JSON.stringify(next);
  cachedRaw = serialized;
  cachedPrefs = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage quota / private mode errors
    }
    window.dispatchEvent(new CustomEvent(PREFS_CHANGE_EVENT));
  }
  return next;
}

/** Resolves "light" | "dark" | "system" into an active ThemeMode. */
export function resolveTheme(pref: ThemePref, isMobile: boolean): ThemeMode {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return isMobile ? "light" : "dark";
}

function subscribePrefs(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onChange = () => onStoreChange();
  window.addEventListener(PREFS_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribePrefs, readPrefs, () => DEFAULT_PREFS);
}

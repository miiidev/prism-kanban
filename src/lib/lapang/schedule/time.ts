/**
 * Pure minute arithmetic & 15-minute grid snapping for deterministic scheduling.
 */

export interface MinuteInterval {
  startMin: number;
  endMin: number;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function snapUp15(mins: number): number {
  return Math.ceil(mins / 15) * 15;
}

export function snapDown15(mins: number): number {
  return Math.floor(mins / 15) * 15;
}

export function snapNearest15(mins: number): number {
  return Math.round(mins / 15) * 15;
}

export function durationMinutes(start: string, end: string): number {
  return Math.max(0, timeToMinutes(end) - timeToMinutes(start));
}

export function durationHours(start: string, end: string): number {
  return durationMinutes(start, end) / 60;
}

export function intervalsOverlap(a: MinuteInterval, b: MinuteInterval): boolean {
  return a.startMin < b.endMin && b.startMin < a.endMin;
}

/**
 * Subtracts `removals` from `base` intervals and returns sorted non-empty remaining intervals.
 */
export function subtractIntervals(
  base: MinuteInterval[],
  removals: MinuteInterval[]
): MinuteInterval[] {
  let current = base
    .filter((b) => b.endMin > b.startMin)
    .sort((a, b) => a.startMin - b.startMin);

  for (const rem of removals) {
    if (rem.endMin <= rem.startMin) continue;
    const next: MinuteInterval[] = [];
    for (const seg of current) {
      if (rem.endMin <= seg.startMin || rem.startMin >= seg.endMin) {
        next.push(seg);
        continue;
      }
      if (rem.startMin > seg.startMin) {
        next.push({ startMin: seg.startMin, endMin: rem.startMin });
      }
      if (rem.endMin < seg.endMin) {
        next.push({ startMin: rem.endMin, endMin: seg.endMin });
      }
    }
    current = next;
  }

  return current.filter((seg) => seg.endMin > seg.startMin);
}

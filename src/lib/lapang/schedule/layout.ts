import { DayStepAllocation } from "../schedule/allocate";
import {
  computeDayFreeBlocks,
  FreeBlock,
  MIN_SESSION_MINUTES,
  ReservedSlot,
} from "../schedule/freeTime";
import { minutesToTime, snapDown15 } from "../schedule/time";
import { StudySession, TimetableData } from "../schedule/types";

const MAX_CONTINUOUS_SESSION_MIN = 120;

function scoreBlockPreference(
  block: FreeBlock,
  pref: TimetableData["preferredTime"]
): number {
  if (!pref) return block.startMin;
  if (pref === "morning") {
    // Prefer blocks starting < 12:00
    return block.startMin < 12 * 60 ? block.startMin : 10_000 + block.startMin;
  }
  if (pref === "afternoon") {
    // Prefer blocks overlapping 12:00 - 18:00
    const inAfternoon = block.startMin < 18 * 60 && block.endMin > 12 * 60;
    return inAfternoon ? block.startMin : 10_000 + block.startMin;
  }
  // evening: prefer >= 17:00 first, then latest available
  const inEvening = block.endMin > 17 * 60;
  return inEvening ? block.startMin - 5_000 : 10_000 + block.startMin;
}

export interface LayoutResult {
  sessionsByStepId: Map<string, StudySession[]>;
  spilloverByStepId: Map<string, number>;
}

/**
 * Phase 2: Daily Block Layout.
 * Places daily step allocations into real free blocks, respecting preferredTime and breakMinutes.
 */
export function layoutDailyAllocations(params: {
  allocations: DayStepAllocation[];
  timetable: TimetableData;
  today: string;
  now: string;
  reserved: ReservedSlot[];
}): LayoutResult {
  const { allocations, timetable, today, now, reserved } = params;

  const byDate = new Map<string, DayStepAllocation[]>();
  for (const alloc of allocations) {
    const list = byDate.get(alloc.date) ?? [];
    list.push({ ...alloc });
    byDate.set(alloc.date, list);
  }

  const sessionsByStepId = new Map<string, StudySession[]>();
  const spilloverByStepId = new Map<string, number>();
  let seq = 1;

  const sortedDates = [...byDate.keys()].sort();
  for (const date of sortedDates) {
    const dayAllocs = (byDate.get(date) ?? []).sort(
      (a, b) => a.stepOrder - b.stepOrder
    );

    const blocks = computeDayFreeBlocks({
      date,
      timetable,
      today,
      now,
      reserved,
    }).sort(
      (a, b) =>
        scoreBlockPreference(a, timetable.preferredTime) -
        scoreBlockPreference(b, timetable.preferredTime)
    );

    // Track cursor inside each block
    const cursors = blocks.map((b) => ({
      startMin: b.startMin,
      endMin: b.endMin,
      placedCount: 0,
    }));

    for (const alloc of dayAllocs) {
      let rem = alloc.minutes;

      for (const cur of cursors) {
        while (rem >= MIN_SESSION_MINUTES) {
          const breakPad = cur.placedCount > 0 ? timetable.breakMinutes : 0;
          const nextStart = cur.startMin + breakPad;
          const availInBlock = snapDown15(cur.endMin - nextStart);
          if (availInBlock < MIN_SESSION_MINUTES) break;

          let dur = Math.min(rem, availInBlock, MAX_CONTINUOUS_SESSION_MIN);
          // Avoid leaving <30m orphan if possible
          if (rem - dur > 0 && rem - dur < MIN_SESSION_MINUTES) {
            if (availInBlock >= rem && rem <= MAX_CONTINUOUS_SESSION_MIN + 30) {
              dur = rem;
            } else if (dur - MIN_SESSION_MINUTES >= MIN_SESSION_MINUTES) {
              dur -= MIN_SESSION_MINUTES;
            }
          }

          const session: StudySession = {
            id: `sess_${date.replaceAll("-", "")}_${seq++}`,
            date,
            start: minutesToTime(nextStart),
            end: minutesToTime(nextStart + dur),
            done: false,
          };

          const existing = sessionsByStepId.get(alloc.stepId) ?? [];
          existing.push(session);
          sessionsByStepId.set(alloc.stepId, existing);

          cur.startMin = nextStart + dur;
          cur.placedCount += 1;
          rem -= dur;
        }
        if (rem < MIN_SESSION_MINUTES) break;
      }

      if (rem > 0) {
        spilloverByStepId.set(
          alloc.stepId,
          (spilloverByStepId.get(alloc.stepId) ?? 0) + rem
        );
      }
    }
  }

  // Sort sessions inside each step chronologically
  for (const [stepId, list] of sessionsByStepId.entries()) {
    list.sort((a, b) =>
      a.date === b.date
        ? a.start.localeCompare(b.start)
        : a.date.localeCompare(b.date)
    );
    sessionsByStepId.set(stepId, list);
  }

  return { sessionsByStepId, spilloverByStepId };
}

import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  MoreHorizontal,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { exportPlansToIcs } from "../lib/lapang/calendar/ics";
import { COURSE_COLORS, pickCourseColor } from "../lib/lapang/courseColors";
import {
  addDays,
  formatDisplayDate,
  formatDisplayTime,
  getNowTimeMY,
  getTodayMY,
  getWeekdayIndex,
  type WeekdayIndex,
} from "../lib/lapang/dates";
import { getMalaysianHolidayName } from "../lib/lapang/holidays/malaysia";
import { computeDayFreeBlocks } from "../lib/lapang/schedule/freeTime";
import { findMissedSessions } from "../lib/lapang/schedule/missed";
import { listPullCandidatesForGap, pullNextSessionIntoGap } from "../lib/lapang/schedule/move";
import { collectReservedSlotsFromPlans } from "../lib/lapang/schedule/multiPlan";
import { QUICK_PICK_MINUTES, rankHeadStarts, rankQuickPicks } from "../lib/lapang/schedule/quickPick";
import { durationHours, durationMinutes, minutesToTime, timeToMinutes } from "../lib/lapang/schedule/time";
import type { PlanRecord, TimetableData } from "../lib/lapang/schedule/types";
import { buildWhatsAppSummary } from "../lib/lapang/whatsappSummary";
import { useModalPresence } from "../lib/useAnimatedPresence";
import type { ScheduledSession, Task } from "../types";
import {
  EditModeBanner,
  EditScheduleButton,
  scheduleBlockStateClass,
  useScheduleEditMode,
} from "./lapang/EditMode";
import { SlidingSegmented } from "./lapang/SlidingSegmented";

const PX_PER_HOUR_NOW = 48;
const TOP_PAD_NOW = 16;
const PX_PER_HOUR_WEEK = 34;
const SHORT_WD = ["M", "T", "W", "T", "F", "S", "S"] as const;
const GRID_HOURS = [8, 10, 12, 14, 16, 18, 20, 22] as const;

interface ScheduleViewProps {
  plans: PlanRecord[];
  timetable: TimetableData;
  tasks: Task[];
  onReshuffle: () => Promise<void>;
  onUpdateSessionStatus: (sessionId: string, status: "done" | "planned" | "missed") => Promise<void>;
  onApplyPlansSessions: (updatedPlans: PlanRecord[]) => Promise<void>;
  onMoveSession: (sessionId: string, next: { date: string; start: string; end: string }) => Promise<void>;
  onMoveClass: (classId: string, next: { day: WeekdayIndex; start: string; end: string }) => Promise<void>;
  onStartFocus: (task: Task, session?: ScheduledSession) => void;
  onToast: (msg: string) => void;
}

function formatDurationLabel(start: string, end: string): string {
  const mins = durationMinutes(start, end);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function formatWeekRange(start: string, end: string): string {
  const [, startDay, startMonth] = formatDisplayDate(start).split(" ");
  const [, endDay, endMonth] = formatDisplayDate(end).split(" ");
  return startMonth === endMonth
    ? `${startDay}–${endDay} ${endMonth}`
    : `${startDay} ${startMonth} – ${endDay} ${endMonth}`;
}

export function ScheduleView({
  plans,
  timetable,
  tasks,
  onReshuffle,
  onUpdateSessionStatus,
  onApplyPlansSessions,
  onMoveSession,
  onMoveClass,
  onStartFocus,
  onToast,
}: ScheduleViewProps) {
  const [subView, setSubView] = useState<"now" | "week">("now");
  const [scheduleMode, setScheduleMode] = useState<"timeline" | "list">("timeline");
  const [spanMode, setSpanMode] = useState<"3d" | "7d">(() =>
    typeof window !== "undefined" && window.innerWidth < 768 ? "3d" : "7d"
  );
  const [anchorDate, setAnchorDate] = useState<string>(() => getTodayMY());
  const [quickPickOpen, setQuickPickOpen] = useState(false);
  const [quickMin, setQuickMin] = useState<number>(45);
  const [reshuffling, setReshuffling] = useState(false);
  const [pullGapKey, setPullGapKey] = useState<string | null>(null);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const { isEditing, toggleEditing } = useScheduleEditMode();
  const shareMenuPresence = useModalPresence(shareMenuOpen, 145);
  const quickPickPresence = useModalPresence(quickPickOpen, 170);

  const weekGridRef = useRef<HTMLDivElement | null>(null);

  // Vertical drag state for Now timeline
  const [nowDrag, setNowDrag] = useState<{
    kind: "class" | "session";
    id: string;
    pointerId: number;
    startClientY: number;
    origStartMin: number;
    origEndMin: number;
    deltaMin: number;
    moved: boolean;
    label: string;
  } | null>(null);

  // 2D drag state for Week timegrid
  const [weekDrag, setWeekDrag] = useState<{
    kind: "class" | "session";
    id: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    colWidth: number;
    origColIdx: number;
    origDate: string;
    origDay: WeekdayIndex;
    origStartMin: number;
    origEndMin: number;
    deltaCols: number;
    deltaMin: number;
    moved: boolean;
    label: string;
  } | null>(null);

  const [prevEditing, setPrevEditing] = useState(isEditing);
  if (prevEditing !== isEditing) {
    setPrevEditing(isEditing);
    if (!isEditing) {
      setNowDrag(null);
      setWeekDrag(null);
    }
  }

  const today = getTodayMY();
  const now = getNowTimeMY();
  const weekday = getWeekdayIndex(today);
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const allFlattenedSessions = useMemo(
    () =>
      plans.flatMap((plan) => {
        const colorKey = plan.data.color ?? "teal";
        const token = COURSE_COLORS[colorKey];
        const label = plan.data.shortLabel ?? plan.title;
        const dueDate = plan.data.deliverables[0]?.due_date ?? null;
        return plan.data.steps.flatMap((step) =>
          step.sessions.map((session) => ({
            plan,
            planId: plan.id,
            planTitle: plan.title,
            shortLabel: label,
            color: token,
            dueDate,
            stepId: step.id,
            stepTitle: step.title,
            session,
          }))
        );
      }),
    [plans]
  );

  const todaysSessions = useMemo(
    () =>
      allFlattenedSessions
        .filter((s) => s.session.date === today)
        .sort((a, b) => a.session.start.localeCompare(b.session.start)),
    [allFlattenedSessions, today]
  );

  const todaysClasses = useMemo(
    () =>
      timetable.classes
        .filter((c) => c.day === weekday)
        .sort((a, b) => a.start.localeCompare(b.start)),
    [timetable.classes, weekday]
  );

  const reservedSlots = useMemo(() => collectReservedSlotsFromPlans(plans), [plans]);

  const todaysFreeGaps = useMemo(
    () =>
      computeDayFreeBlocks({
        date: today,
        timetable,
        today,
        now,
        reserved: reservedSlots,
        minBlockMinutes: 45,
      }),
    [today, timetable, now, reservedSlots]
  );

  const { startHour, endHour } = useMemo(() => {
    let minHr = Math.floor(timeToMinutes(timetable.studyWindow.start) / 60);
    let maxHr = Math.ceil(timeToMinutes(timetable.studyWindow.end) / 60);
    for (const c of todaysClasses) {
      minHr = Math.min(minHr, Math.floor(timeToMinutes(c.start) / 60));
      maxHr = Math.max(maxHr, Math.ceil(timeToMinutes(c.end) / 60));
    }
    for (const s of todaysSessions) {
      minHr = Math.min(minHr, Math.floor(timeToMinutes(s.session.start) / 60));
      maxHr = Math.max(maxHr, Math.ceil(timeToMinutes(s.session.end) / 60));
    }
    return {
      startHour: Math.max(6, Math.min(minHr, 9)),
      endHour: Math.min(24, Math.max(maxHr, 21)),
    };
  }, [timetable.studyWindow.start, timetable.studyWindow.end, todaysClasses, todaysSessions]);

  const upNext = useMemo(
    () =>
      allFlattenedSessions
        .filter(
          (x) => !x.session.done && (x.session.date > today || (x.session.date === today && x.session.end > now))
        )
        .sort((a, b) =>
          a.session.date === b.session.date
            ? a.session.start.localeCompare(b.session.start)
            : a.session.date.localeCompare(b.session.date)
        )[0],
    [allFlattenedSessions, today, now]
  );

  const missedSessions = useMemo(() => findMissedSessions({ plans, today, now }), [plans, today, now]);
  const quickPicks = useMemo(
    () => rankQuickPicks({ plans, minutes: quickMin, today, now }).slice(0, 4),
    [plans, quickMin, today, now]
  );
  const headStarts = useMemo(
    () =>
      quickPicks.length === 0
        ? rankHeadStarts({ plans, minutes: quickMin, today, now }).slice(0, 2)
        : [],
    [plans, quickMin, today, now, quickPicks.length]
  );

  // Week calculations
  const weekMonday = useMemo(() => addDays(anchorDate, -getWeekdayIndex(anchorDate)), [anchorDate]);
  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekMonday, i)), [weekMonday]);
  const visibleDates = useMemo(
    () => (spanMode === "7d" ? weekDates : [anchorDate, addDays(anchorDate, 1), addDays(anchorDate, 2)]),
    [spanMode, weekDates, anchorDate]
  );

  const dueDateSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of plans) {
      for (const d of p.data.deliverables) {
        if (d.due_date) s.add(d.due_date);
      }
    }
    return s;
  }, [plans]);

  const weekStats = useMemo(() => {
    let slottedHrs = 0;
    for (const p of plans) {
      for (const st of p.data.steps) {
        for (const sess of st.sessions) {
          if (sess.date >= weekDates[0] && sess.date <= weekDates[6]) {
            slottedHrs += durationHours(sess.start, sess.end);
          }
        }
      }
    }
    let freeMin = 0;
    for (const d of weekDates) {
      if (d < today) continue;
      const blocks = computeDayFreeBlocks({ date: d, timetable, today, now, reserved: reservedSlots });
      freeMin += blocks.reduce((acc, b) => acc + b.durationMin, 0);
    }
    return {
      slottedHrs: Math.round(slottedHrs * 10) / 10,
      lapangHrs: Math.round((freeMin / 60) * 10) / 10,
    };
  }, [plans, weekDates, today, now, timetable, reservedSlots]);

  const doneCount = todaysSessions.filter((s) => s.session.done).length;
  const allTodayDone = todaysSessions.length > 0 && doneCount === todaysSessions.length;
  const todaysRemainingLapangHours = useMemo(() => {
    const mins = todaysFreeGaps.reduce((acc, g) => acc + g.durationMin, 0);
    return Math.round((mins / 60) * 10) / 10;
  }, [todaysFreeGaps]);

  const handleReshuffleClick = async () => {
    setReshuffling(true);
    try {
      await onReshuffle();
      onToast("Schedule reshuffled with 0 clashes");
    } finally {
      setReshuffling(false);
    }
  };

  const handleExportIcs = () => {
    const ics = exportPlansToIcs(plans);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prism-kanban-${today}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("Exported .ics calendar");
  };

  const handleCopyWhatsApp = async () => {
    const targetPlan = upNext?.plan ?? plans[0];
    if (!targetPlan) {
      onToast("No assignment plans to summarize yet");
      return;
    }
    await navigator.clipboard?.writeText(buildWhatsAppSummary(targetPlan, today));
    onToast("Copied WhatsApp summary to clipboard");
  };

  const launchFocusForStep = (
    stepId: string,
    session?: { id: string; date: string; start: string; end: string; done: boolean }
  ) => {
    const task = taskById.get(stepId);
    if (!task) {
      onToast("Task not found for focus session");
      return;
    }
    const sessRecord: ScheduledSession | undefined = session
      ? {
          id: session.id,
          task_id: stepId,
          date: session.date,
          start_time: session.start,
          end_time: session.end,
          status: session.done ? "done" : "planned",
          updated_at: new Date().toISOString(),
          rev: 1,
        }
      : undefined;
    onStartFocus(task, sessRecord);
  };

  // Now Timeline Vertical Drag Handlers
  const minToY = (mins: number) => TOP_PAD_NOW + ((mins - startHour * 60) / 60) * PX_PER_HOUR_NOW;
  const timelineHeightPx = minToY(endHour * 60) + TOP_PAD_NOW;
  const nowHours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
  const nowMin = timeToMinutes(now);
  const showNowLine = nowMin >= startHour * 60 && nowMin <= endHour * 60;
  const nowY = minToY(nowMin);

  function beginNowDrag(
    e: React.PointerEvent<HTMLButtonElement>,
    info: { kind: "class" | "session"; id: string; start: string; end: string; label: string }
  ) {
    if (!isEditing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setNowDrag({
      ...info,
      pointerId: e.pointerId,
      startClientY: e.clientY,
      origStartMin: timeToMinutes(info.start),
      origEndMin: timeToMinutes(info.end),
      deltaMin: 0,
      moved: false,
    });
  }

  function updateNowDrag(e: React.PointerEvent<HTMLButtonElement>) {
    if (!nowDrag || nowDrag.pointerId !== e.pointerId) return;
    const rawDy = e.clientY - nowDrag.startClientY;
    const isMoved = nowDrag.moved || Math.abs(rawDy) >= 6;
    if (!isMoved) return;
    const rawDelta = Math.round((rawDy / PX_PER_HOUR_NOW) * 4) * 15;
    const clamped = Math.max(
      startHour * 60 - nowDrag.origStartMin,
      Math.min(endHour * 60 - nowDrag.origEndMin, rawDelta)
    );
    if (clamped !== nowDrag.deltaMin || !nowDrag.moved) {
      setNowDrag((p) => (p ? { ...p, deltaMin: clamped, moved: true } : null));
    }
  }

  async function finishNowDrag(e: React.PointerEvent<HTMLButtonElement>, onTap: () => void) {
    if (!nowDrag || nowDrag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const snap = nowDrag;
    setNowDrag(null);
    if (!isEditing) return;
    if (!snap.moved || snap.deltaMin === 0) {
      if (!snap.moved) onTap();
      return;
    }
    const newStart = minutesToTime(snap.origStartMin + snap.deltaMin);
    const newEnd = minutesToTime(snap.origEndMin + snap.deltaMin);
    if (snap.kind === "class") {
      await onMoveClass(snap.id, { day: weekday, start: newStart, end: newEnd });
    } else {
      await onMoveSession(snap.id, { date: today, start: newStart, end: newEnd });
    }
    onToast(`Moved "${snap.label}" to ${formatDisplayTime(newStart)} – ${formatDisplayTime(newEnd)}`);
  }

  // Week 2D Drag Handlers
  function beginWeekDrag(
    e: React.PointerEvent<HTMLButtonElement>,
    info: {
      kind: "class" | "session";
      id: string;
      colIdx: number;
      date: string;
      day: WeekdayIndex;
      start: string;
      end: string;
      label: string;
    }
  ) {
    if (!isEditing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const gridW = weekGridRef.current?.getBoundingClientRect().width ?? 340;
    const colWidth = Math.max(40, (gridW - 46) / visibleDates.length);
    setWeekDrag({
      kind: info.kind,
      id: info.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      colWidth,
      origColIdx: info.colIdx,
      origDate: info.date,
      origDay: info.day,
      origStartMin: timeToMinutes(info.start),
      origEndMin: timeToMinutes(info.end),
      deltaCols: 0,
      deltaMin: 0,
      moved: false,
      label: info.label,
    });
  }

  function updateWeekDrag(e: React.PointerEvent<HTMLButtonElement>) {
    if (!weekDrag || weekDrag.pointerId !== e.pointerId) return;
    const rawDx = e.clientX - weekDrag.startClientX;
    const rawDy = e.clientY - weekDrag.startClientY;
    const isMoved = weekDrag.moved || Math.abs(rawDx) >= 6 || Math.abs(rawDy) >= 6;
    if (!isMoved) return;
    const rawCols = Math.round(rawDx / weekDrag.colWidth);
    const clampedCols = Math.max(
      -weekDrag.origColIdx,
      Math.min(visibleDates.length - 1 - weekDrag.origColIdx, rawCols)
    );
    const rawDelta = Math.round((rawDy / PX_PER_HOUR_WEEK) * 4) * 15;
    const clampedDelta = Math.max(
      8 * 60 - weekDrag.origStartMin,
      Math.min(22 * 60 - weekDrag.origEndMin, rawDelta)
    );
    if (
      clampedCols !== weekDrag.deltaCols ||
      clampedDelta !== weekDrag.deltaMin ||
      !weekDrag.moved
    ) {
      setWeekDrag((p) =>
        p ? { ...p, deltaCols: clampedCols, deltaMin: clampedDelta, moved: true } : null
      );
    }
  }

  async function finishWeekDrag(e: React.PointerEvent<HTMLButtonElement>, onTap: () => void) {
    if (!weekDrag || weekDrag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const snap = weekDrag;
    setWeekDrag(null);
    if (!isEditing) return;
    if (!snap.moved || (snap.deltaCols === 0 && snap.deltaMin === 0)) {
      if (!snap.moved) onTap();
      return;
    }
    const targetDate = visibleDates[snap.origColIdx + snap.deltaCols] ?? snap.origDate;
    const targetDay = getWeekdayIndex(targetDate);
    const newStart = minutesToTime(snap.origStartMin + snap.deltaMin);
    const newEnd = minutesToTime(snap.origEndMin + snap.deltaMin);
    if (snap.kind === "class") {
      await onMoveClass(snap.id, { day: targetDay, start: newStart, end: newEnd });
    } else {
      await onMoveSession(snap.id, { date: targetDate, start: newStart, end: newEnd });
    }
    onToast(`Moved "${snap.label}" to ${formatDisplayDate(targetDate)} ${formatDisplayTime(newStart)}`);
  }

  const listEntries = [
    ...todaysClasses.map((c) => ({
      kind: "class" as const,
      id: c.id,
      start: c.start,
      end: c.end,
      title: c.name,
      venue: c.venue,
      color: c.color,
    })),
    ...todaysSessions.map((item) => ({
      kind: "session" as const,
      id: item.session.id,
      start: item.session.start,
      end: item.session.end,
      item,
    })),
    ...todaysFreeGaps.map((g, idx) => ({
      kind: "gap" as const,
      id: `gap_${idx}_${g.start}`,
      start: g.start,
      end: g.end,
    })),
  ].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Lapang Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-semibold tracking-widest text-teal-dark uppercase">
              {formatDisplayDate(today)} · {Math.round((todaysSessions.filter((s) => s.session.done).reduce((acc, s) => acc + durationMinutes(s.session.start, s.session.end), 0) / 60) * 10) / 10}h / {timetable.maxHoursPerDay}h daily goal
            </p>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-ink">
              {subView === "now" ? "Today's Lapang" : "Week Plan"}
            </h1>
            <div className="w-48 max-w-full h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-teal transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (todaysSessions
                        .filter((s) => s.session.done)
                        .reduce((acc, s) => acc + durationMinutes(s.session.start, s.session.end), 0) /
                        Math.max(30, timetable.maxHoursPerDay * 60)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-1.5 w-full sm:w-auto sm:justify-end">
            <SlidingSegmented
              size="sm"
              value={subView}
              onChange={setSubView}
              options={[
                { value: "now", label: "Now" },
                { value: "week", label: "Week" },
              ]}
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuickPickOpen(true)}
                className="pressable inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-lemon bg-lemon-soft px-3 py-1.5 text-xs font-bold text-lemon-ink hover:brightness-[0.97] whitespace-nowrap"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" />
                <span>I have time</span>
              </button>

              <button
                type="button"
                onClick={handleReshuffleClick}
                disabled={reshuffling}
                aria-label="Reshuffle"
                className="pressable inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-ink hover:bg-muted disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-teal-dark ${reshuffling ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Reshuffle</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShareMenuOpen((v) => !v)}
                  aria-label="Share or export schedule"
                  aria-expanded={shareMenuOpen}
                  className="pressable inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-muted hover:text-ink"
                >
                  <MoreHorizontal className="h-3.5 w-3.5 sm:hidden" />
                  <Share2 className="hidden sm:inline h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Share / Export</span>
                </button>

                {shareMenuPresence.mounted && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setShareMenuOpen(false)}
                    />
                    <div
                      className={`${shareMenuPresence.closing ? "anim-popover-out pointer-events-none" : "anim-popover"} origin-top-right absolute right-0 mt-1.5 w-48 z-40 rounded-xl border border-line bg-surface p-1.5 shadow-overlay space-y-0.5`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShareMenuOpen(false);
                          handleExportIcs();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-ink hover:bg-muted text-left"
                      >
                        <Download className="w-3.5 h-3.5 text-teal-dark shrink-0" />
                        <span>Download .ics calendar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShareMenuOpen(false);
                          void handleCopyWhatsApp();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-ink hover:bg-muted text-left"
                      >
                        <Share2 className="w-3.5 h-3.5 text-teal-dark shrink-0" />
                        <span>Copy WhatsApp summary</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {subView === "now" ? (
          <div key="now" className="space-y-4 anim-view-enter">
            {/* Zero-Guilt Missed Session Strip */}
            {missedSessions.length > 0 && (
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-urgent-border bg-urgent-bg px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs text-urgent-ink">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-urgent" />
                  <span>
                    {missedSessions.length} past session(s) missed, latest:{" "}
                    <strong>{missedSessions[0].stepTitle}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSessionStatus(missedSessions[0].sessionId, "done")}
                    className="pressable rounded-lg border border-urgent-border bg-surface px-2.5 py-1 text-xs font-bold text-ink"
                  >
                    Mark Done
                  </button>
                  <button
                    type="button"
                    onClick={handleReshuffleClick}
                    className="pressable rounded-lg bg-urgent px-2.5 py-1 text-xs font-bold text-white"
                  >
                    Fix now
                  </button>
                </div>
              </section>
            )}

            {/* Day-Complete Celebration Banner */}
            {allTodayDone && (
              <section className="flex items-center gap-3.5 rounded-[14px] border-[1.5px] border-teal bg-teal-soft px-4 py-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-teal text-on-brand">
                  <Check className="h-5 w-5 stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-teal-dark">
                    All {todaysSessions.length} session(s) done for {formatDisplayDate(today)}
                  </p>
                  <p className="text-xs font-medium text-ink">
                    {todaysRemainingLapangHours > 0
                      ? `You earned ${todaysRemainingLapangHours}h of guilt-free lapang today.`
                      : "Everything scheduled for today is wrapped up."}
                  </p>
                </div>
              </section>
            )}

            {/* Up Next Hero Card */}
            <section className="rounded-2xl border border-teal/50 bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              {upNext ? (
                <>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: upNext.color.dot }}
                      />
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-dark">
                        Up Next · {upNext.session.date === today ? "Today" : formatDisplayDate(upNext.session.date)}{" "}
                        {formatDisplayTime(upNext.session.start)}–{formatDisplayTime(upNext.session.end)}
                      </span>
                    </div>
                    <h2 className="text-base font-extrabold text-ink line-clamp-2">{upNext.stepTitle}</h2>
                    <p className="text-xs text-ink-secondary truncate">
                      {upNext.shortLabel} · {formatDurationLabel(upNext.session.start, upNext.session.end)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => launchFocusForStep(upNext.stepId, upNext.session)}
                    className="pressable w-full sm:w-auto inline-flex min-h-[48px] sm:min-h-[42px] items-center justify-center gap-2 rounded-[10px] bg-teal px-4 py-2 text-sm sm:text-xs font-bold text-on-brand hover:bg-teal-hover shrink-0"
                  >
                    <Play className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    <span>Start Focus</span>
                  </button>
                </>
              ) : (
                <p className="text-xs text-ink-secondary">
                  No upcoming scheduled study blocks. Click <strong>Reshuffle</strong> or add a due date to an assignment.
                </p>
              )}
            </section>

            {/* TODAY'S TIMELINE Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-mono text-[11px] font-bold tracking-widest text-ink-secondary uppercase">
                  TODAY&apos;S TIMELINE
                </h2>
                <span className="font-mono text-[11px] font-medium text-ink-subtle">
                  {doneCount}/{todaysSessions.length} done · {timetable.maxHoursPerDay}h cap
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {scheduleMode === "timeline" && (
                  <EditScheduleButton size="sm" isEditing={isEditing} onToggle={toggleEditing} />
                )}
                <SlidingSegmented
                  size="sm"
                  value={scheduleMode}
                  onChange={setScheduleMode}
                  options={[
                    { value: "timeline", label: "Timeline" },
                    { value: "list", label: "List" },
                  ]}
                />
              </div>
            </div>

            {isEditing && scheduleMode === "timeline" && (
              <EditModeBanner message="Drag a block up or down to move it. Moving a class changes it for every week." />
            )}

            {scheduleMode === "timeline" ? (
              <div className="overflow-hidden rounded-[14px] border border-line bg-surface">
                <div style={{ height: `${timelineHeightPx}px` }} className="relative w-full">
                  <div className="pointer-events-none absolute inset-y-0 left-[54px] w-px bg-muted" />

                  {nowHours.map((hr) => {
                    const y = minToY(hr * 60);
                    const hidesLabel = showNowLine && Math.abs(nowMin - hr * 60) < 22;
                    return (
                      <div key={hr} style={{ top: `${y}px` }} className="pointer-events-none absolute inset-x-0">
                        {!hidesLabel && (
                          <span className="absolute -top-2 left-2 font-mono text-[10px] font-medium text-ink-subtle">
                            {String(hr).padStart(2, "0")}:00
                          </span>
                        )}
                        <div className="ml-[54px] h-px bg-muted" />
                      </div>
                    );
                  })}

                  <div className="absolute inset-y-0 right-2 left-[62px]">
                    {/* Fixed University Classes */}
                    {todaysClasses.map((cls) => {
                      const sMin = timeToMinutes(cls.start);
                      const eMin = timeToMinutes(cls.end);
                      const top = minToY(sMin) + 2;
                      const height = Math.max(34, ((eMin - sMin) / 60) * PX_PER_HOUR_NOW - 4);
                      const col = COURSE_COLORS[cls.color ?? pickCourseColor(cls.name)];
                      const isDragging = nowDrag?.kind === "class" && nowDrag.id === cls.id && nowDrag.moved;
                      const dragDyPx = isDragging ? (nowDrag.deltaMin / 60) * PX_PER_HOUR_NOW : 0;
                      const liveStart = isDragging ? minutesToTime(sMin + nowDrag.deltaMin) : cls.start;
                      const liveEnd = isDragging ? minutesToTime(eMin + nowDrag.deltaMin) : cls.end;

                      return (
                        <button
                          key={cls.id}
                          type="button"
                          onPointerDown={(e) =>
                            beginNowDrag(e, {
                              kind: "class",
                              id: cls.id,
                              start: cls.start,
                              end: cls.end,
                              label: cls.name,
                            })
                          }
                          onPointerMove={updateNowDrag}
                          onPointerUp={(e) => finishNowDrag(e, () => {})}
                          onPointerCancel={() => setNowDrag(null)}
                          style={{
                            top: `${top}px`,
                            height: `${height}px`,
                            backgroundColor: col.bg,
                            borderColor: isDragging ? "var(--color-accent-primary)" : isEditing ? col.dot : col.border,
                            transform: isDragging ? `translateY(${dragDyPx}px) scale(1.015)` : undefined,
                          }}
                          className={`absolute inset-x-0 flex items-start justify-between gap-2 overflow-hidden rounded-[10px] border px-3 py-2 text-left ${scheduleBlockStateClass(
                            isEditing,
                            isDragging
                          )}`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: col.dot }} />
                              <p className="truncate text-xs font-bold text-ink">{cls.name}</p>
                            </div>
                            {height >= 44 && (
                              <p style={{ color: col.ink }} className="mt-0.5 truncate font-mono text-[10px] font-medium opacity-85">
                                {liveStart} – {liveEnd}
                                {cls.venue ? ` · ${cls.venue}` : ""}
                              </p>
                            )}
                          </div>
                          <span
                            style={{ color: isDragging ? "var(--color-text-on-accent)" : col.ink }}
                            className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              isDragging ? "bg-teal" : "bg-surface/80"
                            }`}
                          >
                            {isDragging ? liveStart : "CLASS"}
                          </span>
                        </button>
                      );
                    })}

                    {/* Open Lapang Free Gaps */}
                    {todaysFreeGaps.map((g, idx) => {
                      const gapId = `gap_${idx}_${g.start}`;
                      const top = minToY(g.startMin) + 2;
                      const height = Math.max(38, ((g.endMin - g.startMin) / 60) * PX_PER_HOUR_NOW - 4);
                      const candidates =
                        pullGapKey === gapId
                          ? listPullCandidatesForGap({
                              plans,
                              timetable,
                              gapDate: today,
                              gapStart: g.start,
                              gapEnd: g.end,
                              today,
                              now,
                            }).slice(0, 4)
                          : [];

                      return (
                        <React.Fragment key={gapId}>
                          <button
                            type="button"
                            onClick={() => setPullGapKey(pullGapKey === gapId ? null : gapId)}
                            style={{ top: `${top}px`, height: `${height}px` }}
                            className="pressable absolute inset-x-0 flex items-center justify-between gap-2 rounded-[10px] border border-dashed border-teal/60 bg-teal-soft/50 px-3 py-1.5 text-left hover:bg-teal-soft"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-dark" />
                              <span className="truncate font-mono text-[11px] font-bold text-teal-dark">
                                {g.start}–{g.end} · {formatDurationLabel(g.start, g.end)} lapang
                              </span>
                            </div>
                            <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 font-mono text-[10px] font-bold text-teal-dark">
                              + Pull
                            </span>
                          </button>

                          {pullGapKey === gapId && (
                            <div
                              style={{ top: `${top + height + 4}px` }}
                              className="absolute inset-x-0 z-30 rounded-xl border border-line-strong bg-surface p-2.5 space-y-1.5 shadow-modal"
                            >
                              <div className="flex items-center justify-between px-1">
                                <span className="font-mono text-[10px] font-bold uppercase text-teal-dark">
                                  Pull work into {g.start}–{g.end}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setPullGapKey(null)}
                                  className="text-ink-subtle hover:text-ink"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {candidates.length === 0 ? (
                                <p className="px-1 py-1 text-xs text-ink-subtle">
                                  No future sessions eligible to pull into this gap.
                                </p>
                              ) : (
                                candidates.map((cand) => (
                                  <button
                                    key={cand.sessionId}
                                    type="button"
                                    onClick={async () => {
                                      const res = pullNextSessionIntoGap({
                                        plans,
                                        timetable,
                                        gapDate: today,
                                        gapStart: g.start,
                                        gapEnd: g.end,
                                        today,
                                        now,
                                        preferredSessionId: cand.sessionId,
                                      });
                                      if (res) {
                                        await onApplyPlansSessions(res.updatedPlans);
                                        setPullGapKey(null);
                                        onToast(`Pulled "${res.pulledTitle}" into ${res.placedStart}–${res.placedEnd}`);
                                      }
                                    }}
                                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-line bg-muted text-left hover:border-teal"
                                  >
                                    <span className="text-xs font-semibold text-ink truncate">{cand.stepTitle}</span>
                                    <span className="font-mono text-[11px] font-bold text-teal-dark shrink-0 ml-2">
                                      {cand.fitMin}m · {cand.planLabel}
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Slotted Study Sessions */}
                    {todaysSessions.map((item) => {
                      const sMin = timeToMinutes(item.session.start);
                      const eMin = timeToMinutes(item.session.end);
                      const top = minToY(sMin) + 2;
                      const height = Math.max(38, ((eMin - sMin) / 60) * PX_PER_HOUR_NOW - 4);
                      const isDragging =
                        nowDrag?.kind === "session" && nowDrag.id === item.session.id && nowDrag.moved;
                      const dragDyPx = isDragging ? (nowDrag.deltaMin / 60) * PX_PER_HOUR_NOW : 0;
                      const liveStart = isDragging
                        ? minutesToTime(sMin + nowDrag.deltaMin)
                        : item.session.start;

                      return (
                        <button
                          key={item.session.id}
                          type="button"
                          onClick={() => {
                            if (!isEditing) launchFocusForStep(item.stepId, item.session);
                          }}
                          onPointerDown={(e) =>
                            beginNowDrag(e, {
                              kind: "session",
                              id: item.session.id,
                              start: item.session.start,
                              end: item.session.end,
                              label: item.stepTitle,
                            })
                          }
                          onPointerMove={updateNowDrag}
                          onPointerUp={(e) =>
                            finishNowDrag(e, () => launchFocusForStep(item.stepId, item.session))
                          }
                          onPointerCancel={() => setNowDrag(null)}
                          style={{
                            top: `${top}px`,
                            height: `${height}px`,
                            backgroundColor: item.color.bg,
                            borderColor: isDragging
                              ? "var(--color-accent-primary)"
                              : isEditing
                              ? item.color.dot
                              : item.color.border,
                            opacity: item.session.done ? 0.6 : 1,
                            transform: isDragging ? `translateY(${dragDyPx}px) scale(1.015)` : undefined,
                          }}
                          className={`absolute inset-x-0 flex items-center justify-between gap-2 overflow-hidden rounded-[10px] border px-3 py-1.5 text-left ${scheduleBlockStateClass(
                            isEditing,
                            isDragging
                          )}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              role="checkbox"
                              aria-checked={item.session.done}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onUpdateSessionStatus(
                                  item.session.id,
                                  item.session.done ? "planned" : "done"
                                );
                              }}
                              className="shrink-0 cursor-pointer"
                            >
                              <CheckCircle2
                                className="h-4 w-4"
                                style={{ color: item.session.done ? item.color.dot : "var(--color-text-muted)" }}
                              />
                            </span>
                            <div className="min-w-0">
                              <p
                                style={{ color: item.color.ink }}
                                className={`truncate text-xs font-extrabold ${item.session.done ? "line-through" : ""}`}
                              >
                                {item.stepTitle}
                              </p>
                              <p style={{ color: item.color.ink }} className="truncate font-mono text-[10px] opacity-80">
                                {isDragging ? liveStart : item.session.start}–{item.session.end} · {item.shortLabel}
                              </p>
                            </div>
                          </div>

                          {!item.session.done && !isEditing && (
                            <span className="shrink-0 rounded-md bg-teal px-2 py-0.5 font-mono text-[10px] font-bold text-on-brand">
                              Focus
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {/* Live Current-Time Line */}
                    {showNowLine && (
                      <div
                        aria-hidden
                        style={{ top: `${nowY}px` }}
                        className="pointer-events-none absolute -left-2 right-0 z-20 flex items-center"
                      >
                        <span className="h-2.5 w-2.5 rounded-full bg-teal" />
                        <span className="h-[2px] flex-1 bg-teal" />
                        <span className="rounded bg-teal px-1.5 py-0.5 font-mono text-[9px] font-bold text-on-brand">
                          now
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Compact List Mode with Gestalt Uniform Connectedness Rail */
              <div className="relative pl-5 space-y-2">
                <div aria-hidden="true" className="absolute left-[7px] top-3 bottom-3 w-0.5 bg-line" />
                {listEntries.map((entry) => {
                  const isDoneSession = entry.kind === "session" && entry.item.session.done;
                  const isActiveNow = entry.start <= now && entry.end > now;
                  const nodeDot = isDoneSession ? (
                    <span aria-hidden="true" className="absolute -left-5 top-3.5 w-3.5 h-3.5 rounded-full bg-teal border-2 border-canvas" />
                  ) : isActiveNow ? (
                    <span aria-hidden="true" className="absolute -left-5 top-3.5 w-3.5 h-3.5 rounded-full bg-surface border-[3px] border-teal" />
                  ) : (
                    <span aria-hidden="true" className="absolute -left-5 top-3.5 w-3.5 h-3.5 rounded-full bg-surface border-2 border-line-strong" />
                  );
                  if (entry.kind === "class") {
                    return (
                      <div key={entry.id} className="relative">
                        {nodeDot}
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-line bg-muted">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-xs text-ink-secondary">{entry.start}–{entry.end}</span>
                            <span className="text-xs font-bold text-ink truncate">{entry.title}</span>
                          </div>
                          {entry.venue && <span className="font-mono text-[11px] text-ink-subtle">{entry.venue}</span>}
                        </div>
                      </div>
                    );
                  }
                  if (entry.kind === "session") {
                    const { item } = entry;
                    return (
                      <div key={entry.id} className="relative">
                        {nodeDot}
                        <div
                          style={{ backgroundColor: item.color.bg, borderColor: item.color.border }}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSessionStatus(item.session.id, item.session.done ? "planned" : "done")
                              }
                            >
                              <CheckCircle2
                                className="w-4 h-4"
                                style={{ color: item.session.done ? item.color.dot : "var(--color-text-muted)" }}
                              />
                            </button>
                            <span style={{ color: item.color.ink }} className="font-mono text-xs">
                              {entry.start}–{entry.end}
                            </span>
                            <span style={{ color: item.color.ink }} className="text-xs font-bold truncate">
                              {item.stepTitle}
                            </span>
                          </div>
                          {!item.session.done && (
                            <button
                              type="button"
                              onClick={() => launchFocusForStep(item.stepId, item.session)}
                              className="px-2.5 py-1 rounded-lg bg-teal text-on-brand text-[11px] font-bold"
                            >
                              Focus
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={entry.id} className="relative">
                      {nodeDot}
                      <div className="flex items-center justify-between px-3.5 py-2 rounded-xl border border-dashed border-teal/60 bg-teal-soft/50">
                        <span className="font-mono text-xs font-bold text-teal-dark">
                          {entry.start}–{entry.end} · {formatDurationLabel(entry.start, entry.end)} lapang
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Lapang Week (3D / 7D) Proportional Timegrid */
          <div className="space-y-3">
            {/* Week Nav + Edit + 3D/7D Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setAnchorDate((d) => addDays(d, -7))}
                    className="p-1.5 rounded-lg text-ink-secondary hover:bg-muted"
                    aria-label="Previous week"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-2 font-mono text-xs font-bold text-ink">
                    {formatWeekRange(weekDates[0], weekDates[6])}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnchorDate((d) => addDays(d, 7))}
                    className="p-1.5 rounded-lg text-ink-secondary hover:bg-muted"
                    aria-label="Next week"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <span className="font-mono text-[11px] font-medium text-ink-subtle">
                  {weekStats.slottedHrs}h slotted · {weekStats.lapangHrs}h lapang
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <EditScheduleButton size="sm" isEditing={isEditing} onToggle={toggleEditing} />
                <SlidingSegmented
                  size="sm"
                  value={spanMode}
                  onChange={setSpanMode}
                  options={[
                    { value: "3d", label: "3D" },
                    { value: "7d", label: "7D" },
                  ]}
                />
              </div>
            </div>

            {isEditing && (
              <EditModeBanner message="Drag blocks across days or times. Moving a class changes it for every week." />
            )}

            {/* 7-Day Selector Strip */}
            <div className="grid grid-cols-7 gap-1.5">
              {weekDates.map((d, idx) => {
                const isSelected = d === anchorDate;
                const isToday = d === today;
                const hasDue = dueDateSet.has(d);
                const dayNum = Number(d.split("-")[2]);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setAnchorDate(d)}
                    className={`pressable flex cursor-pointer flex-col items-center rounded-[10px] border py-1.5 ${
                      isSelected
                        ? "border-teal bg-teal text-on-brand"
                        : isToday
                        ? "border-teal bg-teal-soft text-teal-dark"
                        : "border-line bg-surface text-ink"
                    }`}
                  >
                    <span className={`font-mono text-[10px] font-semibold ${isSelected ? "text-on-brand/80" : "text-ink-subtle"}`}>
                      {SHORT_WD[idx]}
                    </span>
                    <span className="font-mono text-[13px] font-bold">{dayNum}</span>
                    <span
                      className={`mt-0.5 h-1 w-1 rounded-full ${
                        hasDue ? (isSelected ? "bg-surface" : "bg-urgent") : "bg-transparent"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Proportional 3D/7D Timegrid */}
            <section className="overflow-hidden rounded-[14px] border border-line bg-surface">
              <div
                style={{ gridTemplateColumns: `46px repeat(${visibleDates.length}, minmax(0, 1fr))` }}
                className="grid border-b border-line bg-canvas"
              >
                <div className="py-2" />
                {visibleDates.map((d) => {
                  const holiday = timetable.skipMalaysianHolidays ? getMalaysianHolidayName(d) : null;
                  return (
                    <div
                      key={d}
                      className={`border-l border-line px-2 py-2 font-mono text-[10px] font-bold uppercase ${
                        d === today ? "text-teal-dark" : "text-ink-subtle"
                      }`}
                    >
                      <div>
                        {spanMode === "7d" ? formatDisplayDate(d).split(" ").slice(0, 2).join(" ") : formatDisplayDate(d)}
                      </div>
                      {holiday && (
                        <div className="mt-0.5 truncate text-[9px] text-lemon-ink bg-lemon-soft rounded px-1">
                          {holiday}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div
                ref={weekGridRef}
                style={{
                  height: `${14 * PX_PER_HOUR_WEEK}px`,
                  gridTemplateColumns: `46px repeat(${visibleDates.length}, minmax(0, 1fr))`,
                }}
                className="relative grid"
              >
                <div className="relative bg-canvas/40">
                  {GRID_HOURS.slice(0, -1).map((hr) => (
                    <span
                      key={hr}
                      style={{ top: `${(hr - 8) * PX_PER_HOUR_WEEK + 2}px` }}
                      className="absolute left-1.5 font-mono text-[9px] font-medium text-ink-subtle"
                    >
                      {String(hr).padStart(2, "0")}:00
                    </span>
                  ))}
                </div>

                {visibleDates.map((colDate, colIdx) => {
                  const wd = getWeekdayIndex(colDate);
                  const dayClasses = timetable.classes.filter((c) => c.day === wd);
                  const daySessions = allFlattenedSessions.filter((s) => s.session.date === colDate);
                  const dayGaps =
                    spanMode === "3d" && colDate >= today
                      ? computeDayFreeBlocks({
                          date: colDate,
                          timetable,
                          today,
                          now,
                          reserved: reservedSlots,
                          minBlockMinutes: 60,
                        })
                      : [];
                  const weekNowTopPx = ((nowMin - 8 * 60) / 60) * PX_PER_HOUR_WEEK;

                  return (
                    <div key={colDate} className="relative border-l border-muted">
                      {GRID_HOURS.slice(0, -1).map((hr) => (
                        <div
                          key={hr}
                          style={{ top: `${(hr - 8) * PX_PER_HOUR_WEEK}px` }}
                          className="pointer-events-none absolute inset-x-0 border-t border-muted"
                        />
                      ))}

                      {/* Fixed Classes */}
                      {dayClasses.map((cls) => {
                        const sHr = Math.max(8, timeToMinutes(cls.start) / 60);
                        const eHr = Math.min(22, timeToMinutes(cls.end) / 60);
                        if (eHr <= sHr) return null;
                        const top = (sHr - 8) * PX_PER_HOUR_WEEK + 1;
                        const height = Math.max(24, (eHr - sHr) * PX_PER_HOUR_WEEK - 2);
                        const col = COURSE_COLORS[cls.color ?? pickCourseColor(cls.name)];
                        const isDragging =
                          weekDrag?.kind === "class" &&
                          weekDrag.id === cls.id &&
                          weekDrag.origColIdx === colIdx &&
                          weekDrag.moved;
                        const dxPx = isDragging ? weekDrag.deltaCols * weekDrag.colWidth : 0;
                        const dyPx = isDragging ? (weekDrag.deltaMin / 60) * PX_PER_HOUR_WEEK : 0;
                        const liveStart = isDragging
                          ? minutesToTime(weekDrag.origStartMin + weekDrag.deltaMin)
                          : cls.start;

                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onPointerDown={(e) =>
                              beginWeekDrag(e, {
                                kind: "class",
                                id: cls.id,
                                colIdx,
                                date: colDate,
                                day: wd,
                                start: cls.start,
                                end: cls.end,
                                label: cls.name,
                              })
                            }
                            onPointerMove={updateWeekDrag}
                            onPointerUp={(e) => finishWeekDrag(e, () => {})}
                            onPointerCancel={() => setWeekDrag(null)}
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              backgroundColor: col.bg,
                              borderColor: isDragging
                                ? "var(--color-accent-primary)"
                                : isEditing
                                ? col.dot
                                : col.border,
                              transform: isDragging ? `translate(${dxPx}px, ${dyPx}px) scale(1.03)` : undefined,
                            }}
                            className={`absolute inset-x-1 overflow-hidden rounded-lg border px-1.5 py-1 text-left ${scheduleBlockStateClass(
                              isEditing,
                              isDragging
                            )}`}
                          >
                            <div className="flex items-center gap-1">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: col.dot }} />
                              <p style={{ color: col.ink }} className="truncate text-[10px] font-bold">
                                {isDragging ? liveStart : cls.name}
                              </p>
                            </div>
                          </button>
                        );
                      })}

                      {/* Dashed Lapang Gaps in 3D mode */}
                      {dayGaps.map((g, gi) => {
                        const sHr = Math.max(8, g.startMin / 60);
                        const eHr = Math.min(22, g.endMin / 60);
                        if (eHr <= sHr) return null;
                        const top = (sHr - 8) * PX_PER_HOUR_WEEK + 1;
                        const height = Math.max(22, (eHr - sHr) * PX_PER_HOUR_WEEK - 2);
                        return (
                          <div
                            key={`wg_${gi}`}
                            style={{ top: `${top}px`, height: `${height}px` }}
                            className="pointer-events-none absolute inset-x-1 flex items-center justify-center rounded-lg border border-dashed border-teal/50 bg-teal-soft/40 font-mono text-[9px] font-bold text-teal-dark"
                          >
                            {formatDurationLabel(g.start, g.end)}
                          </div>
                        );
                      })}

                      {/* Study Sessions */}
                      {daySessions.map((item) => {
                        const sHr = Math.max(8, timeToMinutes(item.session.start) / 60);
                        const eHr = Math.min(22, timeToMinutes(item.session.end) / 60);
                        if (eHr <= sHr) return null;
                        const top = (sHr - 8) * PX_PER_HOUR_WEEK + 1;
                        const height = Math.max(24, (eHr - sHr) * PX_PER_HOUR_WEEK - 2);
                        const isDragging =
                          weekDrag?.kind === "session" &&
                          weekDrag.id === item.session.id &&
                          weekDrag.origColIdx === colIdx &&
                          weekDrag.moved;
                        const dxPx = isDragging ? weekDrag.deltaCols * weekDrag.colWidth : 0;
                        const dyPx = isDragging ? (weekDrag.deltaMin / 60) * PX_PER_HOUR_WEEK : 0;

                        return (
                          <button
                            key={item.session.id}
                            type="button"
                            onClick={() => {
                              if (!isEditing) launchFocusForStep(item.stepId, item.session);
                            }}
                            onPointerDown={(e) =>
                              beginWeekDrag(e, {
                                kind: "session",
                                id: item.session.id,
                                colIdx,
                                date: colDate,
                                day: wd,
                                start: item.session.start,
                                end: item.session.end,
                                label: item.stepTitle,
                              })
                            }
                            onPointerMove={updateWeekDrag}
                            onPointerUp={(e) =>
                              finishWeekDrag(e, () => launchFocusForStep(item.stepId, item.session))
                            }
                            onPointerCancel={() => setWeekDrag(null)}
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              backgroundColor: item.color.bg,
                              borderColor: isDragging
                                ? "var(--color-accent-primary)"
                                : isEditing
                                ? item.color.dot
                                : item.color.border,
                              opacity: item.session.done ? 0.55 : 1,
                              transform: isDragging ? `translate(${dxPx}px, ${dyPx}px) scale(1.03)` : undefined,
                            }}
                            className={`absolute inset-x-1 overflow-hidden rounded-lg border px-1.5 py-1 text-left ${scheduleBlockStateClass(
                              isEditing,
                              isDragging
                            )}`}
                          >
                            <p style={{ color: item.color.ink }} className="truncate text-[10px] font-extrabold">
                              {item.stepTitle}
                            </p>
                          </button>
                        );
                      })}

                      {/* Live Current-Time Line on Today */}
                      {colDate === today && nowMin >= 8 * 60 && nowMin <= 22 * 60 && (
                        <div
                          aria-hidden
                          style={{ top: `${weekNowTopPx}px` }}
                          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                        >
                          <span className="-ml-1 h-2 w-2 rounded-full bg-teal" />
                          <span className="h-[2px] flex-1 bg-teal" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Lemon "I have time" Quick-Pick Modal */}
      {quickPickPresence.mounted && (
        <div
          className={`${quickPickPresence.closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-center justify-center p-4`}
          style={{ backgroundColor: "var(--scrim, rgba(5,7,10,0.55))" }}
          onClick={() => setQuickPickOpen(false)}
        >
          <div
            className={`${quickPickPresence.closing ? "anim-modal-spring-out" : "anim-modal-spring"} w-full max-w-md rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-modal`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-lemon-soft px-2.5 py-1 text-xs font-bold text-lemon-ink">
                  <Zap className="h-3.5 w-3.5" />
                  I have time
                </span>
                <span className="text-xs text-ink-secondary">Pick your window</span>
              </div>
              <button
                type="button"
                onClick={() => setQuickPickOpen(false)}
                className="p-1 rounded text-ink-subtle hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_PICK_MINUTES.map((m) => {
                const active = quickMin === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setQuickMin(m)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors ${
                      active
                        ? "border-lemon bg-lemon text-[#1f1900]"
                        : "border-line bg-muted text-ink-secondary"
                    }`}
                  >
                    {m}m
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {quickPicks.map((qp) => (
                <div
                  key={qp.sessionId}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-line bg-muted"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink truncate">{qp.stepTitle}</div>
                    <div className="font-mono text-[11px] text-ink-subtle">
                      {qp.planLabel} · {qp.durMin}m
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickPickOpen(false);
                      launchFocusForStep(qp.stepId, {
                        id: qp.sessionId,
                        date: qp.date,
                        start: qp.start,
                        end: qp.end,
                        done: qp.done,
                      });
                    }}
                    className="pressable shrink-0 px-3 py-1.5 rounded-lg bg-teal text-on-brand text-xs font-bold"
                  >
                    Start
                  </button>
                </div>
              ))}

              {quickPicks.length === 0 &&
                headStarts.map((hs) => (
                  <div
                    key={hs.sessionId}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-line bg-muted"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink truncate">Head start: {hs.stepTitle}</div>
                      <div className="font-mono text-[11px] text-ink-subtle">
                        {hs.planLabel} · {quickMin}m slice
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickPickOpen(false);
                        launchFocusForStep(hs.stepId);
                      }}
                      className="pressable shrink-0 px-3 py-1.5 rounded-lg bg-lemon text-[#1f1900] text-xs font-bold"
                    >
                      Start
                    </button>
                  </div>
                ))}

              {quickPicks.length === 0 && headStarts.length === 0 && (
                <div className="py-4 text-center text-xs text-ink-subtle">
                  No upcoming study blocks match right now.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  Zap,
} from "lucide-react";
import { COURSE_COLORS } from "../lib/lapang/courseColors";
import { exportPlansToIcs } from "../lib/lapang/calendar/ics";
import {
  addDays,
  formatDisplayDate,
  getNowTimeMY,
  getTodayMY,
  getWeekdayIndex,
} from "../lib/lapang/dates";
import { getMalaysianHolidayName } from "../lib/lapang/holidays/malaysia";
import { computeDayFreeBlocks } from "../lib/lapang/schedule/freeTime";
import { findMissedSessions } from "../lib/lapang/schedule/missed";
import { listPullCandidatesForGap, pullNextSessionIntoGap } from "../lib/lapang/schedule/move";
import { collectReservedSlotsFromPlans } from "../lib/lapang/schedule/multiPlan";
import { QUICK_PICK_MINUTES, rankHeadStarts, rankQuickPicks } from "../lib/lapang/schedule/quickPick";
import { durationMinutes } from "../lib/lapang/schedule/time";
import type { PlanRecord, TimetableData } from "../lib/lapang/schedule/types";
import { buildWhatsAppSummary } from "../lib/lapang/whatsappSummary";
import type { ScheduledSession, Task } from "../types";

interface ScheduleViewProps {
  plans: PlanRecord[];
  timetable: TimetableData;
  tasks: Task[];
  onReshuffle: () => Promise<void>;
  onUpdateSessionStatus: (sessionId: string, status: "done" | "planned" | "missed") => Promise<void>;
  onApplyPlansSessions: (updatedPlans: PlanRecord[]) => Promise<void>;
  onStartFocus: (task: Task, session?: ScheduledSession) => void;
  onToast: (msg: string) => void;
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function ScheduleView({
  plans,
  timetable,
  tasks,
  onReshuffle,
  onUpdateSessionStatus,
  onApplyPlansSessions,
  onStartFocus,
  onToast,
}: ScheduleViewProps) {
  const [subView, setSubView] = useState<"now" | "week">("now");
  const [quickMin, setQuickMin] = useState<number>(45);
  const [reshuffling, setReshuffling] = useState(false);
  const [pullGapKey, setPullGapKey] = useState<string | null>(null);

  const today = getTodayMY();
  const now = getNowTimeMY();
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  // Flatten all upcoming sessions
  const allIndexed = useMemo(() => {
    const out: Array<{
      plan: PlanRecord;
      stepId: string;
      stepTitle: string;
      sessionId: string;
      date: string;
      start: string;
      end: string;
      done: boolean;
    }> = [];
    for (const plan of plans) {
      for (const step of plan.data.steps) {
        for (const s of step.sessions) {
          out.push({
            plan,
            stepId: step.id,
            stepTitle: step.title,
            sessionId: s.id,
            date: s.date,
            start: s.start,
            end: s.end,
            done: s.done,
          });
        }
      }
    }
    return out.sort((a, b) =>
      a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)
    );
  }, [plans]);

  const upNext = useMemo(() => {
    return allIndexed.find(
      (x) => !x.done && (x.date > today || (x.date === today && x.end > now))
    );
  }, [allIndexed, today, now]);

  const missedSessions = useMemo(
    () => findMissedSessions({ plans, today, now }),
    [plans, today, now]
  );

  const quickPicks = useMemo(
    () => rankQuickPicks({ plans, minutes: quickMin, today, now }).slice(0, 3),
    [plans, quickMin, today, now]
  );

  const headStarts = useMemo(
    () =>
      quickPicks.length === 0
        ? rankHeadStarts({ plans, minutes: quickMin, today, now }).slice(0, 2)
        : [],
    [plans, quickMin, today, now, quickPicks.length]
  );

  const todayWeekday = getWeekdayIndex(today);
  const todayHoliday = timetable.skipMalaysianHolidays ? getMalaysianHolidayName(today) : null;

  const todayTimeline = useMemo(() => {
    const reserved = collectReservedSlotsFromPlans(plans);
    const freeGaps = computeDayFreeBlocks({
      date: today,
      timetable,
      today,
      now,
      reserved,
    });

    type TimelineItem =
      | {
          kind: "class";
          id: string;
          start: string;
          end: string;
          title: string;
          venue?: string;
        }
      | {
          kind: "study";
          id: string;
          start: string;
          end: string;
          title: string;
          courseLabel: string;
          colorKey: NonNullable<PlanRecord["data"]["color"]>;
          done: boolean;
          stepId: string;
        }
      | {
          kind: "gap";
          id: string;
          start: string;
          end: string;
          durationMin: number;
        };

    const items: TimelineItem[] = [];
    for (const cls of timetable.classes) {
      if (cls.day === todayWeekday) {
        items.push({
          kind: "class",
          id: `cls_${cls.id}`,
          start: cls.start,
          end: cls.end,
          title: cls.name,
          venue: cls.venue,
        });
      }
    }
    for (const s of allIndexed) {
      if (s.date === today) {
        items.push({
          kind: "study",
          id: s.sessionId,
          start: s.start,
          end: s.end,
          title: s.stepTitle,
          courseLabel: s.plan.data.shortLabel ?? s.plan.title,
          colorKey: s.plan.data.color ?? "teal",
          done: s.done,
          stepId: s.stepId,
        });
      }
    }
    for (const g of freeGaps) {
      if (g.durationMin >= 30) {
        items.push({
          kind: "gap",
          id: `gap_${g.start}_${g.end}`,
          start: g.start,
          end: g.end,
          durationMin: g.durationMin,
        });
      }
    }

    return items.sort((a, b) => a.start.localeCompare(b.start));
  }, [plans, timetable, today, now, todayWeekday, allIndexed]);

  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(today, i)),
    [today]
  );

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
    const text = buildWhatsAppSummary(targetPlan, today);
    await navigator.clipboard?.writeText(text);
    onToast("Copied WhatsApp summary to clipboard");
  };

  const launchFocusForStep = (stepId: string, session?: { id: string; date: string; start: string; end: string; done: boolean }) => {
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

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              {subView === "now" ? "Schedule · Today" : "Schedule · Next 7 Days"}
            </h1>
            <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {formatDisplayDate(today)} · Deterministic free-gap allocation
              {todayHoliday ? ` · Holiday: ${todayHoliday}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Now | Week 7D */}
            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              {(
                [
                  { id: "now", label: "Now" },
                  { id: "week", label: "Week 7D" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className="px-3 py-1 rounded-md text-xs font-medium transition-colors"
                  style={{
                    backgroundColor:
                      subView === tab.id ? "var(--color-accent-primary)" : "transparent",
                    color:
                      subView === tab.id
                        ? "var(--color-text-on-accent)"
                        : "var(--color-text-secondary)",
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleReshuffleClick}
              disabled={reshuffling}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:brightness-110 disabled:opacity-60"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-default)",
                color: "var(--color-text-primary)",
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reshuffling ? "animate-spin" : ""}`} />
              <span>Reshuffle</span>
            </button>

            <button
              type="button"
              onClick={handleExportIcs}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:brightness-110"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
                color: "var(--color-text-secondary)",
              }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .ics</span>
            </button>

            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors hover:brightness-110"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
                color: "var(--color-text-secondary)",
              }}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
          </div>
        </div>

        {subView === "now" ? (
          <div className="space-y-4">
            {/* Missed Session Check-in */}
            {missedSessions.length > 0 && (
              <div
                className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3"
                style={{
                  backgroundColor: "var(--urgent-bg)",
                  borderColor: "var(--urgent-border)",
                }}
              >
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" style={{ color: "var(--urgent)" }} />
                  <div>
                    <div className="text-xs font-semibold" style={{ color: "var(--urgent-ink)" }}>
                      {missedSessions.length} past study block{missedSessions.length === 1 ? "" : "s"} unchecked
                    </div>
                    <div className="text-[11px]" style={{ color: "var(--urgent-ink)" }}>
                      Latest: {missedSessions[0].stepTitle} ({formatDisplayDate(missedSessions[0].date)} {missedSessions[0].start})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSessionStatus(missedSessions[0].sessionId, "done")}
                    className="px-2.5 py-1 rounded-md text-xs font-medium"
                    style={{
                      backgroundColor: "var(--color-bg-surface)",
                      color: "var(--color-text-primary)",
                    }}
                  >
                    Mark Done
                  </button>
                  <button
                    type="button"
                    onClick={handleReshuffleClick}
                    className="px-2.5 py-1 rounded-md text-xs font-medium"
                    style={{
                      backgroundColor: "var(--urgent)",
                      color: "#ffffff",
                    }}
                  >
                    Reshuffle Missed
                  </button>
                </div>
              </div>
            )}

            {/* Top Grid: Up Next + Lemon Quick Pick */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Up Next Hero Card */}
              <div
                className="p-4 rounded-xl border flex flex-col justify-between gap-4"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[11px] font-mono uppercase tracking-wider"
                    style={{ color: "var(--color-accent-text)" }}
                  >
                    Up Next
                  </span>
                  {upNext && (
                    <span className="text-xs font-mono" style={{ color: "var(--color-text-secondary)" }}>
                      {upNext.date === today ? "Today" : formatDisplayDate(upNext.date)} · {upNext.start}–{upNext.end}
                    </span>
                  )}
                </div>

                {upNext ? (
                  <>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              COURSE_COLORS[upNext.plan.data.color ?? "teal"].dot,
                          }}
                        />
                        <span className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
                          {upNext.plan.data.shortLabel ?? upNext.plan.title}
                        </span>
                      </div>
                      <div className="text-base font-semibold" style={{ color: "var(--color-text-primary)" }}>
                        {upNext.stepTitle}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-mono" style={{ color: "var(--color-text-muted)" }}>
                        {durationMinutes(upNext.start, upNext.end)} min block
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          launchFocusForStep(upNext.stepId, {
                            id: upNext.sessionId,
                            date: upNext.date,
                            start: upNext.start,
                            end: upNext.end,
                            done: upNext.done,
                          })
                        }
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
                        style={{
                          backgroundColor: "var(--color-accent-primary)",
                          color: "var(--color-text-on-accent)",
                        }}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Start Focus</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-4 text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    All scheduled tasks are complete or unscheduled. Click <strong>Reshuffle</strong> or add a due date to an assignment.
                  </div>
                )}
              </div>

              {/* Lemon "I have time" Quick Pick */}
              <div
                className="p-4 rounded-xl border space-y-3"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--accent-lemon-soft)",
                        color: "var(--accent-lemon-ink)",
                      }}
                    >
                      <Zap className="w-3 h-3" />
                      I have time
                    </span>
                    <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                      Quick-win picker
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PICK_MINUTES.map((m) => {
                    const active = quickMin === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setQuickMin(m)}
                        className="px-2.5 py-1 rounded-md border text-xs font-mono transition-colors"
                        style={{
                          backgroundColor: active ? "var(--accent-lemon)" : "var(--color-bg-chrome)",
                          borderColor: active ? "var(--accent-lemon)" : "var(--color-border-subtle)",
                          color: active ? "#1f1900" : "var(--color-text-secondary)",
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        {m}m
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5">
                  {quickPicks.map((qp) => (
                    <div
                      key={qp.sessionId}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                      style={{
                        backgroundColor: "var(--color-bg-chrome)",
                        borderColor: "var(--color-border-subtle)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
                          {qp.stepTitle}
                        </div>
                        <div className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                          {qp.planLabel} · {qp.durMin}m
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          launchFocusForStep(qp.stepId, {
                            id: qp.sessionId,
                            date: qp.date,
                            start: qp.start,
                            end: qp.end,
                            done: qp.done,
                          })
                        }
                        className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold"
                        style={{
                          backgroundColor: "var(--color-accent-primary)",
                          color: "var(--color-text-on-accent)",
                        }}
                      >
                        Focus
                      </button>
                    </div>
                  ))}
                  {quickPicks.length === 0 &&
                    headStarts.map((hs) => (
                      <div
                        key={hs.sessionId}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                        style={{
                          backgroundColor: "var(--color-bg-chrome)",
                          borderColor: "var(--color-border-subtle)",
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
                            Head start: {hs.stepTitle}
                          </div>
                          <div className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                            {hs.planLabel} · {quickMin}m slice
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => launchFocusForStep(hs.stepId)}
                          className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--accent-lemon)",
                            color: "#1f1900",
                          }}
                        >
                          Start
                        </button>
                      </div>
                    ))}
                  {quickPicks.length === 0 && headStarts.length === 0 && (
                    <div className="text-xs py-2" style={{ color: "var(--color-text-muted)" }}>
                      No upcoming blocks match right now.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Today's Timeline */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                  <Clock className="w-4 h-4" style={{ color: "var(--color-accent-text)" }} />
                  <span>Today’s Timeline</span>
                </div>
                <span className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                  Window {timetable.studyWindow.start}–{timetable.studyWindow.end}
                </span>
              </div>

              {todayTimeline.length === 0 ? (
                <div className="py-6 text-center text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {todayHoliday
                    ? `Public holiday (${todayHoliday}) — rest day enabled in Timetable settings.`
                    : "No classes, study sessions, or remaining free gaps left today."}
                </div>
              ) : (
                <div className="space-y-2">
                  {todayTimeline.map((item) => {
                    if (item.kind === "class") {
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between px-3 py-2.5 rounded-lg border"
                          style={{
                            backgroundColor: "var(--class-bg)",
                            borderColor: "var(--class-border)",
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xs font-mono shrink-0" style={{ color: "var(--class-ink)" }}>
                              {item.start}–{item.end}
                            </span>
                            <span className="text-xs font-medium truncate" style={{ color: "var(--class-ink)" }}>
                              {item.title}
                            </span>
                          </div>
                          {item.venue && (
                            <span className="text-[11px] font-mono shrink-0" style={{ color: "var(--class-ink)" }}>
                              {item.venue}
                            </span>
                          )}
                        </div>
                      );
                    }

                    if (item.kind === "study") {
                      const pal = COURSE_COLORS[item.colorKey];
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border"
                          style={{
                            backgroundColor: pal.bg,
                            borderColor: pal.border,
                            opacity: item.done ? 0.6 : 1,
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSessionStatus(item.id, item.done ? "planned" : "done")
                              }
                              className="shrink-0"
                            >
                              <CheckCircle2
                                className="w-4 h-4"
                                style={{ color: item.done ? pal.dot : "var(--color-text-muted)" }}
                              />
                            </button>
                            <span className="text-xs font-mono shrink-0" style={{ color: pal.ink }}>
                              {item.start}–{item.end}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate" style={{ color: pal.ink }}>
                                {item.title}
                              </div>
                              <div className="text-[11px] truncate" style={{ color: pal.ink }}>
                                {item.courseLabel}
                              </div>
                            </div>
                          </div>
                          {!item.done && (
                            <button
                              type="button"
                              onClick={() =>
                                launchFocusForStep(item.stepId, {
                                  id: item.id,
                                  date: today,
                                  start: item.start,
                                  end: item.end,
                                  done: item.done,
                                })
                              }
                              className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold"
                              style={{
                                backgroundColor: "var(--color-accent-primary)",
                                color: "var(--color-text-on-accent)",
                              }}
                            >
                              <Play className="w-3 h-3" />
                              <span>Focus</span>
                            </button>
                          )}
                        </div>
                      );
                    }

                    // Dashed Lapang Free Gap
                    const candidates =
                      pullGapKey === item.id
                        ? listPullCandidatesForGap({
                            plans,
                            timetable,
                            gapDate: today,
                            gapStart: item.start,
                            gapEnd: item.end,
                            today,
                            now,
                          }).slice(0, 4)
                        : [];

                    return (
                      <div key={item.id} className="space-y-1.5">
                        <div
                          className="flex items-center justify-between px-3 py-2 rounded-lg border border-dashed"
                          style={{
                            borderColor: "var(--color-border-accent)",
                            backgroundColor: "var(--color-accent-subtle)",
                          }}
                        >
                          <div className="flex items-center gap-2.5">
                            <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--color-accent-text)" }} />
                            <span className="text-xs font-mono" style={{ color: "var(--color-accent-text)" }}>
                              {item.start}–{item.end}
                            </span>
                            <span className="text-xs font-medium" style={{ color: "var(--color-accent-text)" }}>
                              Lapang Free Gap · {item.durationMin}m
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPullGapKey(pullGapKey === item.id ? null : item.id)}
                            className="px-2.5 py-1 rounded-md text-[11px] font-semibold"
                            style={{
                              backgroundColor: "var(--color-bg-surface)",
                              color: "var(--color-accent-text)",
                            }}
                          >
                            + Pull
                          </button>
                        </div>

                        {pullGapKey === item.id && (
                          <div
                            className="p-2.5 rounded-lg border space-y-1.5"
                            style={{
                              backgroundColor: "var(--color-bg-chrome)",
                              borderColor: "var(--color-border-default)",
                            }}
                          >
                            {candidates.length === 0 ? (
                              <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                                No future sessions eligible to pull into this gap.
                              </div>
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
                                      gapStart: item.start,
                                      gapEnd: item.end,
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
                                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border text-left hover:brightness-110"
                                  style={{
                                    backgroundColor: "var(--color-bg-surface)",
                                    borderColor: "var(--color-border-subtle)",
                                  }}
                                >
                                  <span className="text-xs font-medium truncate" style={{ color: "var(--color-text-primary)" }}>
                                    {cand.stepTitle}
                                  </span>
                                  <span className="text-[11px] font-mono shrink-0" style={{ color: "var(--color-accent-text)" }}>
                                    {cand.fitMin}m ({cand.planLabel})
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Week 7D View */
          <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
            {weekDates.map((d) => {
              const wd = getWeekdayIndex(d);
              const holiday = timetable.skipMalaysianHolidays
                ? getMalaysianHolidayName(d)
                : null;
              const dayClasses = timetable.classes.filter((c) => c.day === wd);
              const dayStudy = allIndexed.filter((s) => s.date === d);
              const isToday = d === today;

              return (
                <div
                  key={d}
                  className="p-3 rounded-xl border space-y-2.5 min-h-[220px]"
                  style={{
                    backgroundColor: "var(--color-bg-surface)",
                    borderColor: isToday
                      ? "var(--color-border-accent)"
                      : "var(--color-border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div
                        className="text-xs font-semibold"
                        style={{
                          color: isToday
                            ? "var(--color-accent-text)"
                            : "var(--color-text-primary)",
                        }}
                      >
                        {WEEKDAY_SHORT[wd]}
                      </div>
                      <div className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                        {d.slice(5)}
                      </div>
                    </div>
                    {isToday && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          backgroundColor: "var(--color-accent-subtle)",
                          color: "var(--color-accent-text)",
                        }}
                      >
                        Today
                      </span>
                    )}
                  </div>

                  {holiday && (
                    <div
                      className="px-2 py-1 rounded text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--accent-lemon-soft)",
                        color: "var(--accent-lemon-ink)",
                      }}
                    >
                      {holiday}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {dayClasses.map((c) => (
                      <div
                        key={c.id}
                        className="px-2 py-1.5 rounded border text-[11px]"
                        style={{
                          backgroundColor: "var(--class-bg)",
                          borderColor: "var(--class-border)",
                          color: "var(--class-ink)",
                        }}
                      >
                        <div className="font-mono text-[10px]">{c.start}–{c.end}</div>
                        <div className="font-medium truncate">{c.name}</div>
                      </div>
                    ))}

                    {dayStudy.map((s) => {
                      const pal = COURSE_COLORS[s.plan.data.color ?? "teal"];
                      return (
                        <button
                          key={s.sessionId}
                          type="button"
                          onClick={() =>
                            launchFocusForStep(s.stepId, {
                              id: s.sessionId,
                              date: s.date,
                              start: s.start,
                              end: s.end,
                              done: s.done,
                            })
                          }
                          className="w-full text-left px-2 py-1.5 rounded border text-[11px] transition-opacity hover:opacity-85"
                          style={{
                            backgroundColor: pal.bg,
                            borderColor: pal.border,
                            color: pal.ink,
                            opacity: s.done ? 0.55 : 1,
                          }}
                        >
                          <div className="font-mono text-[10px]">{s.start}–{s.end}</div>
                          <div className="font-semibold truncate">{s.stepTitle}</div>
                        </button>
                      );
                    })}

                    {dayClasses.length === 0 && dayStudy.length === 0 && !holiday && (
                      <div className="flex items-center gap-1 text-[11px] pt-2" style={{ color: "var(--color-text-muted)" }}>
                        <Calendar className="w-3 h-3" />
                        <span>Free</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

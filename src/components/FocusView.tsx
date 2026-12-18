import { useEffect, useRef, useState } from "react";
import {
  AudioWaveform,
  Check,
  Pause,
  Play,
  Plus,
  X,
} from "lucide-react";
import { formatDisplayTime } from "../lib/lapang/dates";
import { usePrefs } from "../lib/prefs";
import type { ScheduledSession, Task } from "../types";
import { FocusToggles } from "./lapang/FocusToggles";

interface FocusViewProps {
  task: Task;
  session?: ScheduledSession;
  courseLabel?: string | null;
  upNextTitle?: string | null;
  closing?: boolean;
  onComplete: (task: Task, session?: ScheduledSession) => Promise<{ doneCount: number; totalCount: number } | void>;
  onReschedule?: (session: ScheduledSession) => Promise<void>;
  onClose: () => void;
}

function playEndChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    for (const [offset, freq] of [
      [0, 523.25],
      [0.2, 659.25],
      [0.4, 783.99],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + offset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.6);
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

export function FocusView({
  task,
  session,
  courseLabel,
  upNextTitle,
  closing = false,
  onComplete,
  onReschedule,
  onClose,
}: FocusViewProps) {
  const { focus } = usePrefs();
  const initialSec = Math.max(15, task.estimated_minutes || 45) * 60;
  const [totalSec, setTotalSec] = useState(initialSec);
  const [remainingSec, setRemainingSec] = useState(initialSec);
  const [running, setRunning] = useState(true);
  const [busy, setBusy] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<{
    minutesFocused: number;
    doneCount: number;
    totalCount: number;
  } | null>(null);
  const finishedAlertRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          if (!finishedAlertRef.current) {
            finishedAlertRef.current = true;
            if (focus.chime) playEndChime();
            if (focus.vibrate && typeof navigator !== "undefined" && "vibrate" in navigator) {
              try {
                navigator.vibrate([220, 100, 220]);
              } catch {
                // Ignore vibration errors
              }
            }
          }
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, focus.chime, focus.vibrate]);

  useEffect(() => {
    let cancelled = false;
    const acquire = async () => {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      if (!focus.wakeLock || !nav.wakeLock) return;
      try {
        const sentinel = await nav.wakeLock.request("screen");
        if (cancelled) {
          await sentinel.release();
        } else {
          wakeLockRef.current = sentinel;
        }
      } catch {
        // Wake lock optional on desktop browsers
      }
    };
    acquire();
    return () => {
      cancelled = true;
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [focus.wakeLock]);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const progress = totalSec > 0 ? (totalSec - remainingSec) / totalSec : 1;
  const dashOffset = circumference * (1 - progress);

  const handleAdd15 = () => {
    finishedAlertRef.current = false;
    setTotalSec((t) => t + 15 * 60);
    setRemainingSec((r) => r + 15 * 60);
    setRunning(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (completedSummary) {
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault();
          onClose();
        }
        return;
      }
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
      } else if (e.key === " " && !busy) {
        e.preventDefault();
        setRunning((r) => !r);
      } else if ((e.key === "+" || e.key === "=") && !busy) {
        e.preventDefault();
        handleAdd15();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, completedSummary, onClose]);

  const handleComplete = async () => {
    setBusy(true);
    try {
      const res = await onComplete(task, session);
      const elapsedMin = Math.max(1, Math.round((totalSec - remainingSec) / 60)) || Math.max(15, task.estimated_minutes || 45);
      setCompletedSummary({
        minutesFocused: elapsedMin,
        doneCount: res?.doneCount ?? 1,
        totalCount: res?.totalCount ?? 1,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!session || !onReschedule) return;
    setBusy(true);
    try {
      await onReschedule(session);
    } finally {
      setBusy(false);
    }
  };

  const plannedMins = Math.max(15, task.estimated_minutes || 45);
  const badgeLabel = courseLabel?.trim() || "Focus block";
  const endsAtLabel = new Date(Date.now() + remainingSec * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  if (completedSummary) {
    const pct =
      completedSummary.totalCount > 0
        ? Math.round((completedSummary.doneCount / completedSummary.totalCount) * 100)
        : 100;
    return (
      <div className={`${closing ? "anim-focus-out pointer-events-none" : "anim-focus-enter"} fixed inset-0 z-50 flex flex-col items-center justify-between bg-canvas text-ink px-6 pt-safe pb-safe overflow-y-auto`}>
        <div className="w-full max-w-[420px] my-auto py-8 flex flex-col items-center text-center space-y-5">
          <div className="anim-celebrate-badge w-24 h-24 rounded-full bg-teal text-white flex items-center justify-center shadow-overlay">
            <Check className="w-11 h-11 stroke-[2.75]" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-ink">
              {completedSummary.minutesFocused}m focused! Nice work.
            </h1>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Completed: {task.title}
            </p>
          </div>

          <div className="w-full p-4 rounded-2xl border border-line bg-surface space-y-2.5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-mono font-bold text-teal-dark">
              <span className="truncate">{badgeLabel}</span>
              <span>
                {completedSummary.doneCount}/{completedSummary.totalCount} done ({pct}%)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-teal transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="inline-flex items-center px-3 py-1 rounded-full bg-teal-soft text-teal-dark text-xs font-semibold">
              Guilt-free lapang unlocked
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="pressable w-full min-h-[48px] rounded-xl bg-teal text-on-brand text-sm font-bold hover:bg-teal-hover"
          >
            Back to Workspace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${closing ? "anim-focus-out pointer-events-none" : "anim-focus-enter"} fixed inset-0 z-50 flex flex-col justify-between bg-canvas text-ink px-4 pt-safe pb-safe overflow-y-auto`}>
      {/* Top Bar */}
      <header className="w-full max-w-[460px] mx-auto pt-4 flex items-center justify-between">
        <span className="inline-flex items-center px-3 min-h-[30px] rounded-full border border-teal bg-teal-soft text-[11px] font-bold text-teal-dark truncate max-w-[240px]">
          {badgeLabel}
        </span>

        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close focus mode"
          className="pressable w-10 h-10 rounded-xl border border-line bg-surface flex items-center justify-center text-ink-secondary hover:text-ink"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Center Focus Stack */}
      <main className="w-full max-w-[420px] mx-auto my-auto py-5 space-y-4">
        <div className="text-center space-y-1">
          <h1 className="text-[19px] md:text-[22px] font-bold tracking-[-0.02em] leading-snug text-ink text-balance">
            {task.title}
          </h1>
          <div className="flex items-center justify-center gap-2 text-[11px] font-mono text-ink-subtle flex-wrap">
            <span>
              {session
                ? `Planned ${plannedMins}m · ${formatDisplayTime(session.start_time)} - ${formatDisplayTime(session.end_time)}`
                : `Planned ${plannedMins}m focus block`}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-teal-soft text-teal-dark font-bold">
              Ends at {endsAtLabel}
            </span>
          </div>
        </div>

        {/* Flat Timer Card + Focus Toggles */}
        <div className="rounded-[18px] border border-line bg-surface px-4 py-5 space-y-4 flex flex-col items-center">
          <div className="relative w-44 h-44 flex items-center justify-center">
            <svg className="w-44 h-44 -rotate-90" viewBox="0 0 200 200">
              <circle
                cx="100"
                cy="100"
                r={radius}
                fill="var(--color-accent-subtle)"
                stroke="var(--color-border-subtle)"
                strokeWidth="8"
              />
              <circle
                cx="100"
                cy="100"
                r={radius}
                fill="none"
                stroke="var(--color-accent-primary)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: "stroke-dashoffset 0.5s linear" }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[30px] font-bold font-mono tabular-nums text-ink">
                {formatted}
              </span>
              <span className="text-[11px] font-semibold text-teal-dark mt-0.5">
                {remainingSec === 0 ? "Time's up" : running ? "Focusing" : "Paused"}
              </span>
            </div>
          </div>

          <div className="w-full">
            <FocusToggles />
          </div>
        </div>

        {/* Time's-Up Finish Panel vs Running Controls */}
        {remainingSec === 0 ? (
          <section className="space-y-2.5" aria-label="How far did you get?">
            <h2 className="font-mono text-[11px] font-bold tracking-widest text-ink-subtle uppercase">
              How far did you get?
            </h2>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleComplete()}
              className="pressable w-full rounded-[14px] bg-teal text-on-brand px-4 py-3 text-left flex flex-col gap-0.5 hover:bg-teal-hover disabled:opacity-60"
            >
              <span className="flex items-center gap-1.5 text-[15px] font-bold">
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>{busy ? "Completing..." : "Step complete"}</span>
              </span>
              <span className="text-xs font-medium opacity-90">
                Tick it off and mark session done
              </span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleAdd15}
              className="pressable w-full rounded-[14px] border border-line bg-surface text-ink px-4 py-3 text-left flex flex-col gap-0.5 hover:bg-muted disabled:opacity-60"
            >
              <span className="text-[15px] font-bold">Need 15 more minutes</span>
              <span className="text-xs text-ink-secondary">
                Keeps the timer going for another block
              </span>
            </button>

            {session && onReschedule && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReschedule()}
                className="pressable w-full rounded-[14px] border border-line bg-surface text-ink px-4 py-3 text-left flex flex-col gap-0.5 hover:bg-muted disabled:opacity-60"
              >
                <span className="text-[15px] font-bold">Not finished yet</span>
                <span className="text-xs text-ink-secondary">
                  Reschedule this session into a fresh gap
                </span>
              </button>
            )}
          </section>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="pressable min-h-[44px] rounded-xl border border-line bg-surface text-ink text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-muted"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{running ? "Pause" : "Resume"}</span>
            </button>

            <button
              type="button"
              onClick={handleAdd15}
              className="pressable min-h-[44px] rounded-xl border border-line bg-surface text-ink-secondary text-xs font-semibold flex items-center justify-center gap-1 hover:text-ink hover:bg-muted"
            >
              <Plus className="w-4 h-4" />
              <span>15 min</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleComplete()}
              className="pressable min-h-[44px] rounded-xl bg-teal text-on-brand text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-teal-hover disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{busy ? "Saving..." : "Complete"}</span>
            </button>
          </div>
        )}

        {/* Anchored Lecture Audio Quote & Rubric Notes */}
        {(task.source_quote || task.notes) && (
          <div className="w-full p-3.5 rounded-xl border border-line bg-surface text-left space-y-2">
            {(task.source_timestamp || task.source_quote) && (
              <div
                className="p-2.5 rounded-lg space-y-1"
                style={{ backgroundColor: "var(--color-status-audio-bg)" }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-mono"
                  style={{ color: "var(--color-status-audio-text)" }}
                >
                  <AudioWaveform className="w-3.5 h-3.5" />
                  <span>
                    {task.source_file || "Lecture Audio"}
                    {task.source_timestamp ? ` · ${task.source_timestamp}` : ""}
                  </span>
                </div>
                {task.source_quote && (
                  <p className="text-xs leading-relaxed text-ink">
                    "{task.source_quote}"
                  </p>
                )}
              </div>
            )}
            {task.notes && (
              <p className="text-xs leading-relaxed text-ink-secondary">{task.notes}</p>
            )}
          </div>
        )}
      </main>

      {/* Bottom Up Next Strip */}
      <footer className="w-full max-w-[420px] mx-auto pb-4 text-center text-xs text-ink-subtle">
        {upNextTitle ? `Up next: ${upNextTitle}` : "Stay steady. Complete to mark Done and reshuffle."}
      </footer>
    </div>
  );
}

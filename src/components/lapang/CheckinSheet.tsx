import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { useModalPresence } from "../../lib/useAnimatedPresence";
import { COURSE_COLORS } from "../../lib/lapang/courseColors";
import {
  addDays,
  formatDisplayDate,
  formatDisplayTime,
  getNowTimeMY,
  getTodayMY,
} from "../../lib/lapang/dates";
import { findMissedSessions } from "../../lib/lapang/schedule/missed";
import type { IndexedSession } from "../../lib/lapang/schedule/sessionIndex";
import type { PlanRecord } from "../../lib/lapang/schedule/types";

type Outcome = "done" | "partly" | "skipped";

const OUTCOMES: Array<{ value: Outcome; label: string }> = [
  { value: "done", label: "Done" },
  { value: "partly", label: "Partly" },
  { value: "skipped", label: "Skipped" },
];

const DISMISS_KEY = "prism:v1:checkin_dismissed";
const MAX_ITEMS = 4;

function whenLabel(date: string, start: string, today: string): string {
  const day =
    date === today
      ? "Today"
      : date === addDays(today, -1)
        ? "Yesterday"
        : formatDisplayDate(date);
  return `${day} ${formatDisplayTime(start)}`;
}

export function CheckinSheet({
  plans,
  ready,
  onMarkSessionDone,
  onReshuffle,
  onToast,
}: {
  plans: PlanRecord[];
  ready: boolean;
  onMarkSessionDone: (sessionId: string) => Promise<void>;
  onReshuffle: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Record<string, Outcome>>({});
  const [busy, setBusy] = useState(false);
  const latchedRef = useRef<IndexedSession[]>([]);

  const today = getTodayMY();
  const missed = useMemo(
    () =>
      findMissedSessions({ plans, today, now: getNowTimeMY() }).slice(0, MAX_ITEMS),
    [plans, today]
  );
  const signature = missed.map((m) => m.sessionId).join(",");

  if (!open && !busy) {
    latchedRef.current = missed;
  }
  const shown = open || busy ? latchedRef.current : missed;

  useEffect(() => {
    if (!ready || !signature || open) return;
    try {
      if (window.sessionStorage.getItem(DISMISS_KEY) === signature) return;
    } catch {
      // Ignore sessionStorage errors
    }
    const id = window.setTimeout(() => {
      latchedRef.current = missed;
      setOpen(true);
    }, 600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature]);

  const close = () => {
    try {
      window.sessionStorage.setItem(DISMISS_KEY, signature);
    } catch {
      // Ignore
    }
    setOpen(false);
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      const done = shown.filter((m) => choices[m.sessionId] === "done");
      for (const m of done) {
        await onMarkSessionDone(m.sessionId);
      }
      const remaining = shown.length - done.length;
      if (remaining > 0) {
        await onReshuffle();
        onToast(
          `Moved ${remaining} session${remaining === 1 ? "" : "s"} to a fresh gap`
        );
      } else {
        onToast("Nice, all caught up");
      }
      close();
    } catch (err) {
      onToast(String(err));
    } finally {
      setBusy(false);
    }
  };

  const { mounted, closing } = useModalPresence(open && shown.length > 0, 180);

  if (!mounted || shown.length === 0) return null;

  const doneCount = shown.filter((m) => choices[m.sessionId] === "done").length;
  const moveCount = shown.length - doneCount;

  return (
    <div
      className={`${closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#10231A]/30`}
      role="dialog"
      aria-modal="true"
      aria-label="Quick check-in"
    >
      <div className={`${closing ? "anim-modal-responsive-out" : "anim-modal-responsive"} w-full max-w-[440px] max-h-[85dvh] flex flex-col rounded-t-[24px] md:rounded-2xl border border-line-strong bg-canvas overflow-hidden`}>
        {/* Drag handle on mobile */}
        <div className="pt-2.5 pb-1 flex justify-center md:hidden">
          <div className="w-9 h-1 rounded-full bg-line-strong" />
        </div>

        {/* Header */}
        <div className="px-4 pt-2 pb-3 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[18px] font-bold tracking-[-0.015em] text-ink">
              Quick check-in
            </h2>
            <p className="text-[12px] text-ink-secondary leading-relaxed">
              How did these earlier sessions go? Anything unfinished moves into a fresh gap.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Close check-in"
            className="pressable shrink-0 w-9 h-9 rounded-[10px] border border-line bg-surface flex items-center justify-center text-ink-secondary hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Session Cards */}
        <div className="px-4 pb-3 overflow-y-auto space-y-2.5">
          {shown.map((m) => {
            const cToken = COURSE_COLORS[m.planColor] ?? COURSE_COLORS.teal;
            const current = choices[m.sessionId];
            return (
              <div
                key={m.sessionId}
                className="p-3 rounded-xl border border-line bg-surface space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold truncate max-w-[160px]"
                    style={{
                      backgroundColor: cToken.bg,
                      color: cToken.ink,
                    }}
                  >
                    {m.planLabel}
                  </span>
                  <span className="text-[11px] font-mono text-ink-subtle shrink-0">
                    {whenLabel(m.date, m.start, today)}
                  </span>
                </div>

                <div className="text-[13px] font-semibold text-ink leading-snug">
                  {m.stepTitle}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {OUTCOMES.map((opt) => {
                    const selected = current === opt.value;
                    const isDone = selected && opt.value === "done";
                    const isOtherSelected = selected && opt.value !== "done";
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setChoices((prev) => ({
                            ...prev,
                            [m.sessionId]: opt.value,
                          }))
                        }
                        className={`pressable min-h-[34px] rounded-lg text-[12px] transition-colors ${
                          isDone
                            ? "bg-teal text-on-brand font-bold"
                            : isOtherSelected
                              ? "bg-teal-soft border border-teal text-teal-dark font-bold"
                              : "bg-muted text-ink-secondary font-medium hover:text-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="px-4 pt-2 pb-safe pb-4 space-y-2 border-t border-line bg-canvas">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="pressable w-full min-h-[46px] px-4 rounded-xl bg-teal text-on-brand text-[14px] font-bold flex items-center justify-center gap-2 hover:bg-teal-hover disabled:opacity-60"
          >
            {moveCount > 0 ? (
              <>
                <RefreshCw className="w-4 h-4" />
                <span>
                  {busy
                    ? "Saving..."
                    : `Save & move ${moveCount} to fresh gap`}
                </span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>{busy ? "Saving..." : "Save check-in"}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="w-full min-h-[32px] text-[12px] font-semibold text-ink-secondary hover:text-ink"
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}

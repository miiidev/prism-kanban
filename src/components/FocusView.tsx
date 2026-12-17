import { useEffect, useRef, useState } from "react";
import {
  AudioWaveform,
  Check,
  Pause,
  Play,
  Plus,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { ScheduledSession, Task } from "../types";

interface FocusViewProps {
  task: Task;
  session?: ScheduledSession;
  upNextTitle?: string | null;
  onComplete: (task: Task, session?: ScheduledSession) => Promise<void>;
  onClose: () => void;
}

function playEndChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
  upNextTitle,
  onComplete,
  onClose,
}: FocusViewProps) {
  const initialSec = Math.max(15, task.estimated_minutes || 45) * 60;
  const [totalSec, setTotalSec] = useState(initialSec);
  const [remainingSec, setRemainingSec] = useState(initialSec);
  const [running, setRunning] = useState(true);
  const [keepAwake, setKeepAwake] = useState(true);
  const [muted, setMuted] = useState(false);
  const [completing, setCompleting] = useState(false);
  const chimePlayedRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          if (!chimePlayedRef.current) {
            chimePlayedRef.current = true;
            if (!muted) playEndChime();
          }
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, muted]);

  useEffect(() => {
    let cancelled = false;
    const acquire = async () => {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      if (!keepAwake || !nav.wakeLock) return;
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
  }, [keepAwake]);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const radius = 96;
  const circumference = 2 * Math.PI * radius;
  const progress = totalSec > 0 ? (totalSec - remainingSec) / totalSec : 1;
  const dashOffset = circumference * (1 - progress);

  const handleAdd15 = () => {
    chimePlayedRef.current = false;
    setTotalSec((t) => t + 15 * 60);
    setRemainingSec((r) => r + 15 * 60);
  };

  const handleComplete = async () => {
    setCompleting(true);
    try {
      await onComplete(task, session);
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between p-5 md:p-8 overflow-y-auto"
      style={{ backgroundColor: "var(--color-bg-canvas)" }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between max-w-2xl w-full mx-auto">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setKeepAwake((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium"
            style={{
              backgroundColor: keepAwake ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
              borderColor: keepAwake ? "var(--color-border-accent)" : "var(--color-border-subtle)",
              color: keepAwake ? "var(--color-accent-text)" : "var(--color-text-secondary)",
            }}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Keep awake {keepAwake ? "On" : "Off"}</span>
          </button>

          <button
            type="button"
            onClick={() => setMuted((v) => !v)}
            className="p-1.5 rounded-lg border"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-secondary)",
            }}
            title={muted ? "Unmute end chime" : "Mute end chime"}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
            color: "var(--color-text-secondary)",
          }}
        >
          <X className="w-3.5 h-3.5" />
          <span>Not finished</span>
        </button>
      </div>

      {/* Center Focus Ring & Context */}
      <div className="max-w-xl w-full mx-auto flex flex-col items-center text-center gap-6 my-6">
        <div className="space-y-1.5">
          <div className="text-xs font-mono uppercase tracking-wider" style={{ color: "var(--color-accent-text)" }}>
            Ambient Focus Mode
          </div>
          <h1 className="text-xl md:text-2xl font-semibold" style={{ color: "var(--color-text-primary)" }}>
            {task.title}
          </h1>
          {session && (
            <div className="text-xs font-mono" style={{ color: "var(--color-text-secondary)" }}>
              Scheduled {session.start_time}–{session.end_time}
            </div>
          )}
        </div>

        {/* Countdown Ring */}
        <div className="relative w-56 h-56 flex items-center justify-center">
          <svg className="w-56 h-56 -rotate-90" viewBox="0 0 220 220">
            <circle
              cx="110"
              cy="110"
              r={radius}
              fill="none"
              stroke="var(--color-border-subtle)"
              strokeWidth="8"
            />
            <circle
              cx="110"
              cy="110"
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
            <span
              className="text-4xl font-semibold font-mono tabular-nums"
              style={{ color: "var(--color-text-primary)" }}
            >
              {formatted}
            </span>
            <span className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
              {remainingSec === 0 ? "Session complete" : running ? "Focusing" : "Paused"}
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{running ? "Pause" : "Resume"}</span>
          </button>

          <button
            type="button"
            onClick={handleAdd15}
            className="flex items-center gap-1 px-4 py-2.5 rounded-xl border text-xs font-semibold"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-secondary)",
            }}
          >
            <Plus className="w-4 h-4" />
            <span>15 min</span>
          </button>

          <button
            type="button"
            onClick={handleComplete}
            disabled={completing}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              backgroundColor: "var(--color-accent-primary)",
              color: "var(--color-text-on-accent)",
            }}
          >
            <Check className="w-4 h-4" />
            <span>{completing ? "Completing..." : "Complete"}</span>
          </button>
        </div>

        {/* Anchored Lecture Audio Quote & Rubric Notes */}
        {(task.source_quote || task.notes) && (
          <div
            className="w-full p-4 rounded-xl border text-left space-y-2"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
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
                  <p className="text-xs leading-relaxed" style={{ color: "var(--color-text-primary)" }}>
                    “{task.source_quote}”
                  </p>
                )}
              </div>
            )}
            {task.notes && (
              <p className="text-xs leading-relaxed" style={{ color: "var(--color-text-secondary)" }}>
                {task.notes}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Up Next Strip */}
      <div className="max-w-2xl w-full mx-auto text-center text-xs" style={{ color: "var(--color-text-muted)" }}>
        {upNextTitle ? `Up next: ${upNextTitle}` : "Stay steady — complete to mark Done & reshuffle."}
      </div>
    </div>
  );
}

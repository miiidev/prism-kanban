import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  FileUp,
  Image as ImageIcon,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { api, pickWebBriefFile } from "../api/client";
import { COURSE_COLORS, pickCourseColor } from "../lib/lapang/courseColors";
import type { WeekdayIndex } from "../lib/lapang/dates";
import type {
  ClassBlock,
  TimetableData,
} from "../lib/lapang/schedule/types";

type BreakMinutes = TimetableData["breakMinutes"];
type PreferredTime = TimetableData["preferredTime"];
import { parseTimetableIcs } from "../lib/lapang/timetable/parseIcs";
import { parseTimetablePortalInput, SAMPLE_PORTAL_PASTE } from "../lib/lapang/timetable/parseText";
import type { ParsedTimetableClass } from "../lib/lapang/timetable/types";
import { visibleGridDays } from "../lib/lapang/timetable/weeklyGrid";

interface TimetableViewProps {
  timetable: TimetableData;
  onSaveTimetable: (next: TimetableData) => Promise<void>;
  onToast: (msg: string) => void;
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TimetableView({ timetable, onSaveTimetable, onToast }: TimetableViewProps) {
  const [draft, setDraft] = useState<TimetableData>(timetable);
  const [importTab, setImportTab] = useState<"paste" | "ics" | "screenshot">("paste");
  const [pasteText, setPasteText] = useState("");
  const [pasteHtml, setPasteHtml] = useState<string | undefined>(undefined);
  const [parsedPreview, setParsedPreview] = useState<ParsedTimetableClass[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [importingImage, setImportingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  // Manual add class form
  const [newName, setNewName] = useState("");
  const [newDay, setNewDay] = useState<WeekdayIndex>(0);
  const [newStart, setNewStart] = useState("10:00");
  const [newEnd, setNewEnd] = useState("12:00");
  const [newVenue, setNewVenue] = useState("");

  useEffect(() => {
    setDraft(timetable);
  }, [timetable]);

  const handleParsePaste = (plain: string, html?: string) => {
    setPasteText(plain);
    setPasteHtml(html);
    if (!plain.trim() && !html) {
      setParsedPreview([]);
      setParseWarnings([]);
      return;
    }
    const res = parseTimetablePortalInput({ plainText: plain, htmlText: html });
    setParsedPreview(res.classes);
    setParseWarnings(res.warnings);
  };

  const handleIcsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = parseTimetableIcs(text);
    setParsedPreview(res.classes);
    setParseWarnings(res.warnings);
    onToast(`Parsed ${res.classes.length} class slot(s) from ${file.name}`);
  };

  const handleScreenshotImport = async () => {
    const picked = await pickWebBriefFile("image/*");
    if (!picked) return;
    setImportingImage(true);
    try {
      const classes = await api.extractTimetableImage(picked.base64, picked.mimeType);
      setParsedPreview(classes);
      setParseWarnings(
        classes.length === 0 ? ["No classes detected in screenshot. Try Tier 1 paste or .ics."] : []
      );
      onToast(`Extracted ${classes.length} class slot(s) with your BYOK model`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingImage(false);
    }
  };

  const applyParsedClasses = async () => {
    if (parsedPreview.length === 0) return;
    const cleaned: ClassBlock[] = parsedPreview.map((c, idx) => ({
      id: `imp_${Date.now()}_${idx}`,
      day: c.day,
      start: c.start,
      end: c.end,
      name: c.name,
      venue: c.venue,
      color: c.color ?? pickCourseColor(c.name),
    }));
    const next: TimetableData = { ...draft, classes: cleaned };
    setDraft(next);
    setParsedPreview([]);
    setPasteText("");
    setPasteHtml(undefined);
    await saveAndReshuffle(next);
  };

  const handleAddManualClass = () => {
    if (!newName.trim()) return;
    const item: ClassBlock = {
      id: `cls_${Date.now()}`,
      name: newName.trim(),
      day: newDay,
      start: newStart,
      end: newEnd,
      venue: newVenue.trim() || undefined,
      color: pickCourseColor(newName),
    };
    setDraft((prev) => ({
      ...prev,
      classes: [...prev.classes, item],
    }));
    setNewName("");
    setNewVenue("");
  };

  const handleRemoveClass = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      classes: prev.classes.filter((c) => c.id !== id),
    }));
  };

  const saveAndReshuffle = async (target: TimetableData = draft) => {
    setSaving(true);
    try {
      await onSaveTimetable(target);
      onToast("Timetable saved & schedule reshuffled");
    } finally {
      setSaving(false);
    }
  };

  const gridDays = visibleGridDays(draft.classes, false);

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Timetable & Study Boundaries
            </h1>
            <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              Import classes deterministically (.ics / portal paste) or via BYOK vision, then set your daily capacity.
            </p>
          </div>
          <button
            type="button"
            onClick={() => saveAndReshuffle()}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              backgroundColor: "var(--color-accent-primary)",
              color: "var(--color-text-on-accent)",
            }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save & Reshuffle"}</span>
          </button>
        </div>

        {/* 2-Tier Importer + Study Boundaries */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 2-Tier Importer */}
          <div
            className="p-4 rounded-xl border space-y-3"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                2-Tier Timetable Importer
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "paste", label: "Portal Paste" },
                    { id: "ics", label: ".ics File" },
                    { id: "screenshot", label: "Screenshot (AI)" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setImportTab(t.id)}
                    className="px-2.5 py-1 rounded-md text-[11px] font-medium"
                    style={{
                      backgroundColor:
                        importTab === t.id ? "var(--color-accent-subtle)" : "transparent",
                      color:
                        importTab === t.id
                          ? "var(--color-accent-text)"
                          : "var(--color-text-secondary)",
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {importTab === "paste" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    Tier 1b: Instant EN/BM portal table or text parser (0 API calls)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleParsePaste(SAMPLE_PORTAL_PASTE)}
                    className="text-[11px] font-medium hover:underline"
                    style={{ color: "var(--color-accent-text)" }}
                  >
                    Try Sample
                  </button>
                </div>
                <textarea
                  value={pasteText}
                  onPaste={(e) => {
                    const html = e.clipboardData.getData("text/html") || undefined;
                    const plain = e.clipboardData.getData("text/plain");
                    if (plain || html) {
                      e.preventDefault();
                      handleParsePaste(plain, html);
                    }
                  }}
                  onChange={(e) => handleParsePaste(e.target.value, pasteHtml)}
                  rows={5}
                  placeholder="Paste your university portal timetable table or text here..."
                  className="w-full p-2.5 rounded-lg border text-xs outline-none resize-none"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>
            )}

            {importTab === "ics" && (
              <label
                className="flex flex-col items-center justify-center gap-2 p-6 rounded-lg border border-dashed cursor-pointer hover:brightness-110"
                style={{
                  backgroundColor: "var(--color-bg-chrome)",
                  borderColor: "var(--color-border-default)",
                }}
              >
                <FileUp className="w-5 h-5" style={{ color: "var(--color-accent-text)" }} />
                <span className="text-xs font-medium" style={{ color: "var(--color-text-primary)" }}>
                  Choose university .ics calendar file
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                  Tier 1a: Deterministic RFC 5545 parser
                </span>
                <input type="file" accept=".ics,text/calendar" className="hidden" onChange={handleIcsUpload} />
              </label>
            )}

            {importTab === "screenshot" && (
              <div
                className="flex flex-col items-center justify-center gap-2.5 p-6 rounded-lg border border-dashed"
                style={{
                  backgroundColor: "var(--color-bg-chrome)",
                  borderColor: "var(--color-border-default)",
                }}
              >
                <ImageIcon className="w-5 h-5" style={{ color: "var(--color-accent-text)" }} />
                <span className="text-xs font-medium text-center" style={{ color: "var(--color-text-primary)" }}>
                  Tier 2: Extract classes from a timetable screenshot using your BYOK AI key
                </span>
                <button
                  type="button"
                  onClick={handleScreenshotImport}
                  disabled={importingImage}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--color-accent-primary)",
                    color: "var(--color-text-on-accent)",
                  }}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{importingImage ? "Extracting..." : "Upload Screenshot"}</span>
                </button>
              </div>
            )}

            {parseWarnings.length > 0 && (
              <div
                className="p-2.5 rounded-lg border flex items-start gap-2 text-[11px]"
                style={{
                  backgroundColor: "var(--urgent-bg)",
                  borderColor: "var(--urgent-border)",
                  color: "var(--urgent-ink)",
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{parseWarnings.join(" ")}</span>
              </div>
            )}

            {parsedPreview.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium" style={{ color: "var(--color-accent-text)" }}>
                    Preview ({parsedPreview.length} class slots)
                  </span>
                  <button
                    type="button"
                    onClick={applyParsedClasses}
                    className="px-3 py-1 rounded-md text-xs font-semibold"
                    style={{
                      backgroundColor: "var(--color-accent-primary)",
                      color: "var(--color-text-on-accent)",
                    }}
                  >
                    Apply & Reshuffle
                  </button>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {parsedPreview.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded border text-[11px]"
                      style={{
                        backgroundColor:
                          c.confidence === "review" ? "var(--urgent-bg)" : "var(--color-bg-chrome)",
                        borderColor:
                          c.confidence === "review"
                            ? "var(--urgent-border)"
                            : "var(--color-border-subtle)",
                        color: "var(--color-text-primary)",
                      }}
                    >
                      <span className="truncate font-medium">{c.name}</span>
                      <span className="font-mono shrink-0 ml-2">
                        {WEEKDAY_SHORT[c.day]} {c.start}–{c.end}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Study Boundaries & Holidays */}
          <div
            className="p-4 rounded-xl border space-y-3"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
              <CalendarClock className="w-4 h-4" style={{ color: "var(--color-accent-text)" }} />
              <span>Study Boundaries & Rules</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                  Study Start
                </label>
                <input
                  type="time"
                  value={draft.studyWindow.start}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      studyWindow: { ...p.studyWindow, start: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                  Study End
                </label>
                <input
                  type="time"
                  value={draft.studyWindow.end}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      studyWindow: { ...p.studyWindow, end: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                  Daily Cap (hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  step={0.5}
                  value={draft.maxHoursPerDay}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      maxHoursPerDay: Math.max(0.5, Math.min(12, Number(e.target.value) || 4)),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                  Break Between Sessions
                </label>
                <select
                  value={draft.breakMinutes}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      breakMinutes: Number(e.target.value) as BreakMinutes,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-primary)",
                  }}
                >
                  {[0, 10, 15, 30].map((b) => (
                    <option key={b} value={b}>
                      {b} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] mb-1.5" style={{ color: "var(--color-text-muted)" }}>
                Preferred Study Time
              </label>
              <div className="flex gap-1.5">
                {(["morning", "afternoon", "evening"] as PreferredTime[]).map((pref) => {
                  const active = draft.preferredTime === pref;
                  return (
                    <button
                      key={pref}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          preferredTime: active ? null : pref,
                        }))
                      }
                      className="flex-1 py-1.5 rounded-lg border text-xs font-medium capitalize transition-colors"
                      style={{
                        backgroundColor: active
                          ? "var(--color-accent-subtle)"
                          : "var(--color-bg-chrome)",
                        borderColor: active
                          ? "var(--color-border-accent)"
                          : "var(--color-border-subtle)",
                        color: active
                          ? "var(--color-accent-text)"
                          : "var(--color-text-secondary)",
                      }}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
            </div>

            <label
              className="flex items-center justify-between p-2.5 rounded-lg border cursor-pointer"
              style={{
                backgroundColor: "var(--color-bg-chrome)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div>
                <div className="text-xs font-medium" style={{ color: "var(--color-text-primary)" }}>
                  Respect Malaysian Public Holidays
                </div>
                <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                  Skip auto-scheduling on national holidays (2025–2027)
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.skipMalaysianHolidays}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, skipMalaysianHolidays: e.target.checked }))
                }
                className="w-4 h-4 accent-[#12b886]"
              />
            </label>
          </div>
        </div>

        {/* Weekly Class Grid + Manual Add */}
        <div
          className="p-4 rounded-xl border space-y-4"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Weekly Class Schedule ({draft.classes.length} slots)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            {gridDays.map((dayIdx) => {
              const dayClasses = draft.classes
                .filter((c) => c.day === dayIdx)
                .sort((a, b) => a.start.localeCompare(b.start));
              return (
                <div
                  key={dayIdx}
                  className="p-2.5 rounded-lg border space-y-2 min-h-[140px]"
                  style={{
                    backgroundColor: "var(--color-bg-chrome)",
                    borderColor: "var(--color-border-subtle)",
                  }}
                >
                  <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    {WEEKDAYS[dayIdx]}
                  </div>
                  {dayClasses.length === 0 ? (
                    <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                      No classes
                    </div>
                  ) : (
                    dayClasses.map((c) => {
                      const pal = COURSE_COLORS[c.color ?? pickCourseColor(c.name)];
                      return (
                        <div
                          key={c.id}
                          className="p-2 rounded-md border flex items-start justify-between gap-1.5"
                          style={{
                            backgroundColor: pal.bg,
                            borderColor: pal.border,
                            color: pal.ink,
                          }}
                        >
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono">
                              {c.start}–{c.end}
                            </div>
                            <div className="text-xs font-medium truncate">{c.name}</div>
                            {c.venue && <div className="text-[10px] truncate">{c.venue}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveClass(c.id)}
                            className="p-0.5 rounded opacity-70 hover:opacity-100"
                            title="Remove class"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>

          {/* Inline Add Class */}
          <div
            className="p-3 rounded-lg border flex flex-wrap items-end gap-2"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="flex-1 min-w-[160px]">
              <label className="block text-[10px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                Course / Class Name
              </label>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. CSC302 Software Eng"
                className="w-full px-2.5 py-1.5 rounded border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
            <div>
              <label className="block text-[10px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                Day
              </label>
              <select
                value={newDay}
                onChange={(e) => setNewDay(Number(e.target.value) as WeekdayIndex)}
                className="px-2.5 py-1.5 rounded border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              >
                {WEEKDAYS.map((w, i) => (
                  <option key={w} value={i}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                Start
              </label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="px-2 py-1.5 rounded border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
            <div>
              <label className="block text-[10px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                End
              </label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="px-2 py-1.5 rounded border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
            <div>
              <label className="block text-[10px] mb-1" style={{ color: "var(--color-text-muted)" }}>
                Venue
              </label>
              <input
                value={newVenue}
                onChange={(e) => setNewVenue(e.target.value)}
                placeholder="DK2"
                className="w-24 px-2 py-1.5 rounded border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>
            <button
              type="button"
              onClick={handleAddManualClass}
              className="flex items-center gap-1 px-3 py-1.5 rounded text-xs font-semibold"
              style={{
                backgroundColor: "var(--color-accent-primary)",
                color: "var(--color-text-on-accent)",
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Class</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

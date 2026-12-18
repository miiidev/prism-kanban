import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  FileUp,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { api, pickWebBriefFile } from "../api/client";
import {
  COURSE_COLOR_KEYS,
  COURSE_COLORS,
  type CourseColorKey,
  pickCourseColor,
} from "../lib/lapang/courseColors";
import { formatDisplayDate, getTodayMY, type WeekdayIndex } from "../lib/lapang/dates";
import type { ClassBlock, TimetableData } from "../lib/lapang/schedule/types";
import { parseTimetableIcs } from "../lib/lapang/timetable/parseIcs";
import { parseTimetablePortalInput, SAMPLE_PORTAL_PASTE } from "../lib/lapang/timetable/parseText";
import type { ParsedTimetableClass } from "../lib/lapang/timetable/types";
import { visibleGridDays } from "../lib/lapang/timetable/weeklyGrid";
import { useModalPresence } from "../lib/useAnimatedPresence";
import type { AiSettingsView } from "../types";
import { AiKeySwitcher } from "./AiKeySwitcher";
import { EditModeBanner, EditScheduleButton, useScheduleEditMode } from "./lapang/EditMode";
import { SlidingSegmented } from "./lapang/SlidingSegmented";
import { WeeklyClassGrid } from "./lapang/WeeklyClassGrid";

type BreakMinutes = TimetableData["breakMinutes"];
type PreferredTime = TimetableData["preferredTime"];

interface TimetableViewProps {
  timetable: TimetableData;
  aiSettings?: AiSettingsView | null;
  onAiSettingsChange?: (next: AiSettingsView) => void;
  onOpenAiSettings?: () => void;
  onSaveTimetable: (next: TimetableData) => Promise<void>;
  onToast: (msg: string) => void;
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TimetableView({
  timetable,
  aiSettings,
  onAiSettingsChange,
  onOpenAiSettings,
  onSaveTimetable,
  onToast,
}: TimetableViewProps) {
  const [draft, setDraft] = useState<TimetableData>(timetable);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const { isEditing, toggleEditing } = useScheduleEditMode();

  // Class Edit / Add Modal
  const [editingClass, setEditingClass] = useState<ClassBlock | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [modalName, setModalName] = useState("");
  const [modalDay, setModalDay] = useState<WeekdayIndex>(0);
  const [modalStart, setModalStart] = useState("10:00");
  const [modalEnd, setModalEnd] = useState("12:00");
  const [modalVenue, setModalVenue] = useState("");
  const [modalColor, setModalColor] = useState<CourseColorKey>("teal");
  const [confirmDeleteClass, setConfirmDeleteClass] = useState(false);

  // On-demand overlays (Import Timetable & Study Rules)
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  const importModalPresence = useModalPresence(importModalOpen, 170);
  const rulesModalPresence = useModalPresence(rulesModalOpen, 170);
  const addModalPresence = useModalPresence(addModalOpen, 165);

  // 2-Tier Importer state
  const [importTab, setImportTab] = useState<"paste" | "ics" | "screenshot">("paste");
  const [pasteText, setPasteText] = useState("");
  const [pasteHtml, setPasteHtml] = useState<string | undefined>(undefined);
  const [parsedPreview, setParsedPreview] = useState<ParsedTimetableClass[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [importingImage, setImportingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (addModalOpen) setConfirmDeleteClass(false);
  }, [addModalOpen, editingClass]);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(timetable);

  const today = getTodayMY();

  const saveAndReshuffle = async (target: TimetableData = draft) => {
    setSaving(true);
    try {
      await onSaveTimetable(target);
      onToast("Timetable saved & schedule reshuffled");
    } finally {
      setSaving(false);
    }
  };

  const openAddModal = (day: WeekdayIndex = 0) => {
    setEditingClass(null);
    setConfirmDeleteClass(false);
    setModalName("");
    setModalDay(day);
    setModalStart("10:00");
    setModalEnd("12:00");
    setModalVenue("");
    setModalColor("teal");
    setAddModalOpen(true);
  };

  const openEditModal = (cls: ClassBlock) => {
    setEditingClass(cls);
    setModalName(cls.name);
    setModalDay(cls.day);
    setModalStart(cls.start);
    setModalEnd(cls.end);
    setModalVenue(cls.venue ?? "");
    setModalColor(cls.color ?? pickCourseColor(cls.name));
    setAddModalOpen(true);
  };

  const handleSaveModalClass = async () => {
    if (!modalName.trim()) return;
    let nextClasses: ClassBlock[];
    if (editingClass) {
      nextClasses = draft.classes.map((c) =>
        c.id === editingClass.id
          ? {
              ...c,
              name: modalName.trim(),
              day: modalDay,
              start: modalStart,
              end: modalEnd,
              venue: modalVenue.trim() || undefined,
              color: modalColor,
            }
          : c
      );
    } else {
      nextClasses = [
        ...draft.classes,
        {
          id: `cls_${Date.now()}`,
          name: modalName.trim(),
          day: modalDay,
          start: modalStart,
          end: modalEnd,
          venue: modalVenue.trim() || undefined,
          color: modalColor,
        },
      ];
    }
    const next: TimetableData = { ...draft, classes: nextClasses };
    setDraft(next);
    setAddModalOpen(false);
    await saveAndReshuffle(next);
  };

  const handleDeleteModalClass = async () => {
    if (!editingClass) return;
    const next: TimetableData = {
      ...draft,
      classes: draft.classes.filter((c) => c.id !== editingClass.id),
    };
    setDraft(next);
    setAddModalOpen(false);
    await saveAndReshuffle(next);
  };

  const handleMoveClassOnGrid = async (
    cls: ClassBlock,
    nextPos: { day: WeekdayIndex; start: string; end: string }
  ) => {
    const next: TimetableData = {
      ...draft,
      classes: draft.classes.map((c) =>
        c.id === cls.id ? { ...c, day: nextPos.day, start: nextPos.start, end: nextPos.end } : c
      ),
    };
    setDraft(next);
    await onSaveTimetable(next);
    onToast(`Moved "${cls.name}" to ${WEEKDAY_SHORT[nextPos.day]} ${nextPos.start}–${nextPos.end}`);
  };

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

  const listDays = visibleGridDays(draft.classes, false);

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Lapang Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-semibold tracking-widest text-teal-dark uppercase">
              {formatDisplayDate(today)} · {draft.classes.length} classes
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-[-0.02em] text-ink">
              Weekly Timetable
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EditScheduleButton size="sm" isEditing={isEditing} onToggle={toggleEditing} />
            <SlidingSegmented
              size="sm"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "grid", label: "Grid" },
                { value: "list", label: "List" },
              ]}
            />
            <button
              type="button"
              onClick={() => setRulesModalOpen(true)}
              className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink hover:bg-muted"
            >
              <CalendarClock className="h-3.5 w-3.5 text-teal-dark" />
              <span>Rules</span>
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink hover:bg-muted"
            >
              <Upload className="h-3.5 w-3.5 text-teal-dark" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => openAddModal(0)}
              className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] bg-teal px-3.5 py-1.5 text-xs font-bold text-on-brand hover:bg-teal-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Class</span>
            </button>
            {(isDirty || saving) && (
              <button
                type="button"
                onClick={() => saveAndReshuffle()}
                disabled={saving}
                className="pressable inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] border border-teal bg-teal-soft px-3.5 py-1.5 text-xs font-bold text-teal-dark hover:brightness-95 disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{saving ? "Saving..." : "Save & Reshuffle"}</span>
              </button>
            )}
          </div>
        </div>

        {isEditing && (
          <EditModeBanner message="Drag any class across days or times, or tap an empty day column to add a class. Tap Done when finished." />
        )}

        {/* Interactive Weekly Timetable Grid / List */}
        <section className="rounded-2xl border border-line bg-surface p-3 md:p-4">
          {viewMode === "grid" ? (
            <WeeklyClassGrid
              classes={draft.classes}
              isEditing={isEditing}
              onOpenClass={openEditModal}
              onMoveClass={handleMoveClassOnGrid}
              onAddAtDay={(day) => openAddModal(day)}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              {listDays.map((dayIdx) => {
                const dayClasses = draft.classes
                  .filter((c) => c.day === dayIdx)
                  .sort((a, b) => a.start.localeCompare(b.start));
                return (
                  <div
                    key={dayIdx}
                    className="p-2.5 rounded-xl border border-line bg-muted/50 space-y-2 min-h-[140px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink">{WEEKDAYS[dayIdx]}</span>
                      <button
                        type="button"
                        onClick={() => openAddModal(dayIdx)}
                        className="p-1 rounded hover:bg-surface text-ink-secondary"
                        title={`Add class on ${WEEKDAYS[dayIdx]}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {dayClasses.length === 0 ? (
                      <div className="text-[11px] text-ink-subtle">No classes</div>
                    ) : (
                      dayClasses.map((c) => {
                        const pal = COURSE_COLORS[c.color ?? pickCourseColor(c.name)];
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="w-full text-left p-2 rounded-lg border transition-opacity hover:opacity-90"
                            style={{
                              backgroundColor: pal.bg,
                              borderColor: pal.border,
                              color: pal.ink,
                            }}
                          >
                            <div className="text-[10px] font-mono">
                              {c.start}–{c.end}
                            </div>
                            <div className="text-xs font-bold truncate">{c.name}</div>
                            {c.venue && <div className="text-[10px] truncate opacity-80">{c.venue}</div>}
                          </button>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* On-Demand Timetable Import Modal */}
        {importModalPresence.mounted && (
          <div
            className={`${importModalPresence.closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4`}
            style={{ backgroundColor: "var(--scrim, rgba(5,7,10,0.55))" }}
            onClick={() => setImportModalOpen(false)}
          >
            <div
              className={`${importModalPresence.closing ? "anim-modal-responsive-out" : "anim-modal-responsive"} w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-[24px] md:rounded-2xl border border-line bg-surface p-5 md:p-6 space-y-4 shadow-modal`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center md:hidden -mt-1">
                <div className="w-9 h-1 rounded-full bg-line-strong" />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-ink">Import Timetable</h2>
                  <p className="text-xs text-ink-secondary">
                    Paste portal text, upload .ics, or extract from a screenshot.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="p-1.5 rounded-lg text-ink-subtle hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <SlidingSegmented
                size="sm"
                value={importTab}
                onChange={setImportTab}
                options={[
                  { value: "paste", label: "Paste" },
                  { value: "ics", label: ".ics" },
                  { value: "screenshot", label: "Image AI" },
                ]}
              />

            {importTab === "paste" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-ink-subtle">
                    Tier 1b: Instant EN/BM portal table or text parser
                  </span>
                  <button
                    type="button"
                    onClick={() => handleParsePaste(SAMPLE_PORTAL_PASTE)}
                    className="text-[11px] font-bold text-teal-dark hover:underline"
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
                  className="w-full p-2.5 rounded-xl border border-line bg-muted text-xs text-ink outline-none resize-none"
                />
              </div>
            )}

            {importTab === "ics" && (
              <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-line-strong bg-muted cursor-pointer hover:brightness-105">
                <FileUp className="w-5 h-5 text-teal-dark" />
                <span className="text-xs font-bold text-ink">Choose university .ics calendar file</span>
                <span className="text-[11px] text-ink-subtle">Tier 1a: Deterministic RFC 5545 parser</span>
                <input type="file" accept=".ics,text/calendar" className="hidden" onChange={handleIcsUpload} />
              </label>
            )}

            {importTab === "screenshot" && (
              <div className="space-y-2.5">
                <AiKeySwitcher
                  aiSettings={aiSettings ?? null}
                  onSettingsChange={onAiSettingsChange}
                  onManageKeys={onOpenAiSettings}
                />
                <div className="flex flex-col items-center justify-center gap-2.5 p-6 rounded-xl border border-dashed border-line-strong bg-muted">
                  <ImageIcon className="w-5 h-5 text-teal-dark" />
                  <span className="text-xs font-semibold text-center text-ink">
                    Tier 2: Extract classes from a timetable screenshot using your active AI key
                  </span>
                  <button
                    type="button"
                    onClick={handleScreenshotImport}
                    disabled={importingImage}
                    className="pressable flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-teal text-on-brand text-xs font-bold"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>{importingImage ? "Extracting..." : "Upload Screenshot"}</span>
                  </button>
                </div>
              </div>
            )}

            {parseWarnings.length > 0 && (
              <div className="p-2.5 rounded-xl border border-urgent-border bg-urgent-bg flex items-start gap-2 text-[11px] text-urgent-ink">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-urgent" />
                <span>{parseWarnings.join(" ")}</span>
              </div>
            )}

            {parsedPreview.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-teal-dark">
                    Preview ({parsedPreview.length} class slots)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await applyParsedClasses();
                      setImportModalOpen(false);
                    }}
                    className="pressable px-3 py-1.5 rounded-lg bg-teal text-on-brand text-xs font-bold"
                  >
                    Apply & Reshuffle
                  </button>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {parsedPreview.map((c) => (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] ${
                        c.confidence === "review"
                          ? "border-urgent-border bg-urgent-bg text-urgent-ink"
                          : "border-line bg-muted text-ink"
                      }`}
                    >
                      <span className="truncate font-semibold">{c.name}</span>
                      <span className="font-mono shrink-0 ml-2">
                        {WEEKDAY_SHORT[c.day]} {c.start}–{c.end}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </div>
          </div>
        )}

        {/* On-Demand Study Boundaries & Rules Modal */}
        {rulesModalPresence.mounted && (
          <div
            className={`${rulesModalPresence.closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4`}
            style={{ backgroundColor: "var(--scrim, rgba(5,7,10,0.55))" }}
            onClick={() => setRulesModalOpen(false)}
          >
            <div
              className={`${rulesModalPresence.closing ? "anim-modal-responsive-out" : "anim-modal-responsive"} w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-t-[24px] md:rounded-2xl border border-line bg-surface p-5 md:p-6 space-y-4 shadow-modal`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-center md:hidden -mt-1">
                <div className="w-9 h-1 rounded-full bg-line-strong" />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-base font-bold text-ink">
                  <CalendarClock className="w-4 h-4 text-teal-dark" />
                  <span>Study Boundaries & Rules</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRulesModalOpen(false)}
                  className="p-1.5 rounded-lg text-ink-subtle hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Study Start</label>
                <input
                  type="time"
                  value={draft.studyWindow.start}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      studyWindow: { ...p.studyWindow, start: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Study End</label>
                <input
                  type="time"
                  value={draft.studyWindow.end}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      studyWindow: { ...p.studyWindow, end: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Daily Cap (hours)</label>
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
                  className="w-full px-2.5 py-1.5 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Break Between Sessions</label>
                <select
                  value={draft.breakMinutes}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      breakMinutes: Number(e.target.value) as BreakMinutes,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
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
              <label className="block text-[11px] text-ink-subtle mb-1.5">Preferred Study Time</label>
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
                      className={`flex-1 py-1.5 rounded-xl border text-xs font-semibold capitalize transition-colors ${
                        active
                          ? "border-teal bg-teal-soft text-teal-dark"
                          : "border-line bg-muted text-ink-secondary"
                      }`}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center justify-between p-2.5 rounded-xl border border-line bg-muted cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-ink">Respect Malaysian Public Holidays</div>
                <div className="text-[11px] text-ink-subtle">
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

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRulesModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-line bg-surface text-xs font-semibold text-ink-secondary hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await saveAndReshuffle(draft);
                  setRulesModalOpen(false);
                }}
                className="pressable px-4 py-2 rounded-xl bg-teal text-on-brand text-xs font-bold hover:bg-teal-hover disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save Rules"}
              </button>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Class Edit / Add Modal */}
      {addModalPresence.mounted && (
        <div
          className={`${addModalPresence.closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-center justify-center p-4`}
          style={{ backgroundColor: "var(--scrim, rgba(5,7,10,0.55))" }}
          onClick={() => setAddModalOpen(false)}
        >
          <div
            className={`${addModalPresence.closing ? "anim-modal-spring-out" : "anim-modal-spring"} w-full max-w-md rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-modal`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink">
                {editingClass ? "Edit Class Slot" : "Add Class Slot"}
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1 rounded text-ink-subtle hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Course / Class Name</label>
                <input
                  value={modalName}
                  onChange={(e) => setModalName(e.target.value)}
                  placeholder="e.g. CSC302 Software Engineering"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-ink-subtle mb-1">Day</label>
                  <select
                    value={modalDay}
                    onChange={(e) => setModalDay(Number(e.target.value) as WeekdayIndex)}
                    className="w-full px-2.5 py-2 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                  >
                    {WEEKDAYS.map((w, i) => (
                      <option key={w} value={i}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-ink-subtle mb-1">Start</label>
                  <input
                    type="time"
                    value={modalStart}
                    onChange={(e) => setModalStart(e.target.value)}
                    className="w-full px-2 py-2 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-subtle mb-1">End</label>
                  <input
                    type="time"
                    value={modalEnd}
                    onChange={(e) => setModalEnd(e.target.value)}
                    className="w-full px-2 py-2 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-ink-subtle mb-1">Venue (optional)</label>
                <input
                  value={modalVenue}
                  onChange={(e) => setModalVenue(e.target.value)}
                  placeholder="e.g. DK2 / Lecture Hall A"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-muted text-xs text-ink outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-ink-subtle mb-1.5">Course Color</label>
                <div className="flex flex-wrap gap-2">
                  {COURSE_COLOR_KEYS.map((ck) => {
                    const pal = COURSE_COLORS[ck];
                    const selected = modalColor === ck;
                    return (
                      <button
                        key={ck}
                        type="button"
                        onClick={() => setModalColor(ck)}
                        className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-transform ${
                          selected ? "scale-110" : "opacity-80 hover:opacity-100"
                        }`}
                        style={{
                          backgroundColor: pal.bg,
                          borderColor: selected ? pal.dot : pal.border,
                        }}
                        title={pal.label}
                      >
                        <span className="w-3 h-3 rounded-full" style={{ backgroundColor: pal.dot }} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {editingClass && confirmDeleteClass && (
              <div className="p-3 rounded-xl border border-danger-border bg-danger-bg flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-danger-ink truncate">
                  Delete {modalName || "this class"}?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteClass(false)}
                    className="px-2.5 py-1 rounded-lg border border-line bg-surface text-xs font-medium text-ink-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteModalClass}
                    className="px-2.5 py-1 rounded-lg bg-danger text-white text-xs font-bold"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              {editingClass ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteClass(true)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-danger hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Class</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-ink-secondary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveModalClass}
                  className="pressable px-4 py-1.5 rounded-[10px] bg-teal text-on-brand text-xs font-bold"
                >
                  {editingClass ? "Save Changes" : "Add Class"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

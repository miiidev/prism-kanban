import { useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Cloud,
  CloudOff,
  Download,
  Kanban,
  Key,
  LogIn,
  LogOut,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Smartphone,
  Sun,
} from "lucide-react";
import type { WeekdayIndex } from "../lib/lapang/dates";
import type { PlanRecord, TimetableData } from "../lib/lapang/schedule/types";
import { LEAD_MINUTE_OPTIONS, type ThemePref, updatePrefs, usePrefs } from "../lib/prefs";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import { usePwaInstall } from "../lib/web/usePwaInstall";
import type {
  AiSettingsView,
  BoardData,
  FolderNode,
  QueuedBriefItem,
  ScheduledSession,
  Task,
  ThemeMode,
} from "../types";
import { CloudSyncPanel } from "./CloudSyncPanel";
import { FocusToggles } from "./lapang/FocusToggles";
import { OfflineBanner } from "./lapang/OfflineBanner";
import { SlidingSegmented } from "./lapang/SlidingSegmented";
import { ScheduleView } from "./ScheduleView";
import { TimetableView } from "./TimetableView";

export type MobileTab = "today" | "timetable" | "boards" | "sync";

interface MobileShellProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
  theme: ThemeMode;
  themePref: ThemePref;
  onToggleTheme: () => void;
  onChangeThemePref: (next: ThemePref) => void;
  sync: CloudSyncState;
  plans: PlanRecord[];
  timetable: TimetableData;
  aiSettings?: AiSettingsView | null;
  onAiSettingsChange?: (next: AiSettingsView) => void;
  tasks: Task[];
  tree: FolderNode[];
  board: BoardData | null;
  activeFolderId: string | null;
  queuedBriefs: QueuedBriefItem[];
  onSelectFolder: (folderId: string | null) => void;
  onReshuffle: () => Promise<void>;
  onUpdateSessionStatus: (sessionId: string, status: "done" | "planned" | "missed") => Promise<void>;
  onApplyPlansSessions: (updatedPlans: PlanRecord[]) => Promise<void>;
  onMoveSession: (sessionId: string, next: { date: string; start: string; end: string }) => Promise<void>;
  onMoveClass: (classId: string, next: { day: WeekdayIndex; start: string; end: string }) => Promise<void>;
  onSaveTimetable: (next: TimetableData) => Promise<void>;
  onStartFocus: (task: Task, session?: ScheduledSession) => void;
  onOpenImport: () => void;
  onOpenAiSettings: () => void;
  onOpenAuth: () => void;
  onSelectTask: (task: Task) => void;
  onMoveTask: (taskId: string, targetColId: string, newOrder: number) => Promise<void>;
  onToggleDone: (task: Task) => Promise<void>;
  onCreateTask: (folderId: string, columnId: string, title: string) => Promise<void>;
  onProcessOfflineQueue: () => Promise<void>;
  onWorkspaceImported: () => Promise<void>;
  onToast: (msg: string) => void;
}

function collectAssignments(nodes: FolderNode[], out: Array<{ id: string; label: string }> = []) {
  for (const n of nodes) {
    if (n.kind === "assignment") {
      out.push({ id: n.id, label: n.name });
    }
    if (n.children.length > 0) collectAssignments(n.children, out);
  }
  return out;
}

export function MobileShell({
  activeTab,
  onChangeTab,
  theme,
  themePref,
  onToggleTheme,
  onChangeThemePref,
  sync,
  plans,
  timetable,
  aiSettings,
  onAiSettingsChange,
  tasks,
  tree,
  board,
  activeFolderId,
  queuedBriefs,
  onSelectFolder,
  onReshuffle,
  onUpdateSessionStatus,
  onApplyPlansSessions,
  onMoveSession,
  onMoveClass,
  onSaveTimetable,
  onStartFocus,
  onOpenImport,
  onOpenAiSettings,
  onOpenAuth,
  onSelectTask,
  onMoveTask,
  onToggleDone,
  onCreateTask,
  onProcessOfflineQueue,
  onWorkspaceImported,
  onToast,
}: MobileShellProps) {
  const [boardColIndex, setBoardColIndex] = useState(0);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [reminderHint, setReminderHint] = useState<string | null>(null);
  const prefs = usePrefs();
  const pwaInstall = usePwaInstall();

  const handleToggleReminders = async () => {
    setReminderHint(null);
    const nextEnabled = !prefs.reminders.enabled;
    if (!nextEnabled) {
      updatePrefs({ reminders: { enabled: false } });
      return;
    }
    if (typeof Notification === "undefined") {
      setReminderHint("Notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission === "denied") {
      setReminderHint("Notifications are blocked in your browser site settings.");
      return;
    }
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setReminderHint("Permission not granted. Enable notifications to receive alerts.");
        return;
      }
    }
    updatePrefs({ reminders: { enabled: true } });
  };

  const assignmentOptions = useMemo(() => collectAssignments(tree), [tree]);

  const title =
    activeTab === "today"
      ? "Today"
      : activeTab === "timetable"
      ? "Timetable"
      : activeTab === "boards"
      ? "Boards"
      : "Sync & Account";

  const syncLabel =
    sync.status === "synced"
      ? "Synced"
      : sync.status === "syncing"
      ? "Syncing"
      : sync.status === "offline"
      ? "Offline"
      : "Local";

  const activeColumns = board?.columns ?? [];
  const activeCol = activeColumns[boardColIndex] ?? activeColumns[0];
  const activeColTasks = activeCol
    ? (board?.tasks ?? []).filter((t) => t.column_id === activeCol.id)
    : [];

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!board || !activeCol || !newTaskTitle.trim()) return;
    setAddingTask(true);
    try {
      await onCreateTask(board.folder.id, activeCol.id, newTaskTitle.trim());
      setNewTaskTitle("");
    } finally {
      setAddingTask(false);
    }
  };

  return (
    <div className="h-[100dvh] w-screen flex flex-col overflow-hidden bg-canvas text-ink">
      {/* Flat Mobile Header */}
      <header className="min-h-[56px] pt-safe shrink-0 flex items-center justify-between px-4 border-b border-line bg-muted">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[17px] font-bold tracking-[-0.015em] text-ink truncate">
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {pwaInstall.canInstall && (
            <button
              type="button"
              onClick={() => void pwaInstall.promptInstall()}
              className="pressable flex items-center gap-1.5 px-3 min-h-[36px] rounded-full bg-teal text-on-brand text-[12px] font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onChangeTab("sync")}
            className={`pressable flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-full border text-[11px] font-semibold ${
              sync.status === "synced"
                ? "bg-teal-soft border-teal text-teal-dark"
                : "bg-surface border-line text-ink-secondary"
            }`}
          >
            {sync.status === "offline" ? (
              <CloudOff className="w-3.5 h-3.5" />
            ) : (
              <Cloud className="w-3.5 h-3.5" />
            )}
            <span>{syncLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="pressable w-11 h-11 rounded-xl border border-line bg-surface text-ink-secondary flex items-center justify-center hover:text-ink"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <OfflineBanner queuedCount={queuedBriefs.length} />

      {/* Main Scrollable Content */}
      <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeTab === "today" && (
          <ScheduleView
            plans={plans}
            timetable={timetable}
            tasks={tasks}
            onReshuffle={onReshuffle}
            onUpdateSessionStatus={onUpdateSessionStatus}
            onApplyPlansSessions={onApplyPlansSessions}
            onMoveSession={onMoveSession}
            onMoveClass={onMoveClass}
            onStartFocus={onStartFocus}
            onToast={onToast}
          />
        )}

        {activeTab === "timetable" && (
          <TimetableView
            timetable={timetable}
            aiSettings={aiSettings}
            onAiSettingsChange={onAiSettingsChange}
            onOpenAiSettings={onOpenAiSettings}
            onSaveTimetable={onSaveTimetable}
            onToast={onToast}
          />
        )}

        {activeTab === "boards" && (
          <div className="flex-1 overflow-y-auto p-4 pb-8 space-y-3.5">
            {/* Assignment Picker */}
            <div className="space-y-1">
              <label htmlFor="mobile-board-select" className="text-[11px] font-semibold text-ink-secondary">
                Assignment board
              </label>
              <select
                id="mobile-board-select"
                value={activeFolderId ?? ""}
                onChange={(e) => {
                  onSelectFolder(e.target.value || null);
                  setBoardColIndex(0);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-line-strong bg-surface text-[14px] font-semibold text-ink outline-none min-h-[46px]"
              >
                {assignmentOptions.length === 0 ? (
                  <option value="">No assignments yet: tap + to add a brief</option>
                ) : (
                  assignmentOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Segmented Column Picker (To Do | Doing | Done) */}
            {activeColumns.length > 0 && (
              <SlidingSegmented
                value={String(boardColIndex)}
                onChange={(val) => setBoardColIndex(Number(val))}
                options={activeColumns.map((col, idx) => {
                  const count = (board?.tasks ?? []).filter((t) => t.column_id === col.id).length;
                  return {
                    value: String(idx),
                    label: `${col.name} (${count})`,
                  };
                })}
              />
            )}

            {/* Quick Add Task inside Active Column */}
            {board && activeCol && (
              <form onSubmit={handleQuickAddTask} className="flex items-center gap-2">
                <input
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder={`Add task to ${activeCol.name}...`}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-line bg-surface text-[14px] text-ink placeholder:text-ink-subtle outline-none focus:border-teal"
                />
                <button
                  type="submit"
                  disabled={addingTask || !newTaskTitle.trim()}
                  className="pressable min-h-[44px] px-4 rounded-xl bg-teal text-on-brand text-[13px] font-bold disabled:opacity-50"
                >
                  Add
                </button>
              </form>
            )}

            {/* Single-column Task List */}
            <div className="space-y-2.5">
              {activeColTasks.map((task) => {
                const isDone = (activeCol?.name ?? "").toLowerCase() === "done";
                return (
                  <div
                    key={task.id}
                    onClick={() => onSelectTask(task)}
                    className="p-3.5 rounded-xl border border-line bg-surface space-y-3 active:bg-muted/40 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onToggleDone(task);
                        }}
                        className="mt-0.5 shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center"
                        aria-label={isDone ? "Mark task incomplete" : "Mark task done"}
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5 text-teal-dark" />
                        ) : (
                          <Circle className="w-5 h-5 text-ink-subtle" />
                        )}
                      </button>
                      <span
                        className={`flex-1 text-[14px] font-semibold leading-snug ${
                          isDone ? "line-through text-ink-subtle" : "text-ink"
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pl-9">
                      <div className="flex items-center gap-2 text-[11px] font-mono text-ink-subtle">
                        <span>{task.priority}</span>
                        <span>· {task.estimated_minutes || 45}m</span>
                        {task.due_date && <span>· {task.due_date.slice(5)}</span>}
                      </div>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {activeColumns.length > 1 && (
                          <select
                            value={task.column_id}
                            onChange={(e) => void onMoveTask(task.id, e.target.value, 0)}
                            aria-label="Move task column"
                            className="min-h-[36px] px-2.5 rounded-lg border border-line bg-muted text-[12px] font-medium text-ink-secondary outline-none"
                          >
                            {activeColumns.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        )}
                        {!isDone && (
                          <button
                            type="button"
                            onClick={() => onStartFocus(task)}
                            className="pressable min-h-[36px] flex items-center gap-1 px-3 rounded-lg bg-teal text-on-brand text-[12px] font-bold"
                          >
                            <Play className="w-3 h-3" />
                            <span>Focus</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {activeColTasks.length === 0 && (
                <div className="p-6 rounded-xl border border-dashed border-line bg-surface/60 text-center space-y-1.5">
                  <div className="text-[13px] font-semibold text-ink">
                    No tasks in {activeCol?.name ?? "this column"}
                  </div>
                  <p className="text-[12px] text-ink-secondary">
                    Add a task above or tap the + button to extract tasks from a brief or lecture audio.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "sync" && (
          <div className="flex-1 overflow-y-auto p-4 pb-8 space-y-3.5">
            {/* Account Status Card */}
            <div className="p-4 rounded-xl border border-line bg-surface flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-teal-soft text-teal-dark flex items-center justify-center font-bold text-sm shrink-0">
                  {sync.user?.email ? sync.user.email.slice(0, 1).toUpperCase() : "L"}
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-ink truncate">
                    {sync.user ? sync.user.email ?? "Signed in" : "Device-only mode"}
                  </div>
                  <div className="text-[12px] text-ink-secondary truncate">
                    {sync.user
                      ? "Cloud sync active across devices"
                      : sync.configured
                      ? "Sign in to sync across PC and phone"
                      : "Local IndexedDB storage"}
                  </div>
                </div>
              </div>
              {sync.user ? (
                <button
                  type="button"
                  onClick={() => void sync.signOutUser()}
                  className="pressable shrink-0 flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-line bg-muted text-[12px] font-semibold text-ink-secondary hover:text-ink"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              ) : sync.configured ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="pressable shrink-0 flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-teal text-on-brand text-[12px] font-bold"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in</span>
                </button>
              ) : null}
            </div>

            {/* Install Mobile App (PWA) */}
            <div
              className={`p-4 rounded-xl border bg-surface flex items-center justify-between gap-3 ${
                pwaInstall.canInstall ? "border-teal" : "border-line"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Smartphone className="w-4 h-4 shrink-0 text-teal-dark" />
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-ink">
                    {pwaInstall.isStandalone ? "Installed as Mobile App ✓" : "Install Mobile App"}
                  </div>
                  <div className="text-[12px] text-ink-secondary">
                    {pwaInstall.isStandalone
                      ? "Running standalone with offline cache"
                      : pwaInstall.isIos
                      ? "In Safari, tap Share then Add to Home Screen"
                      : pwaInstall.canInstall
                      ? "Add Prism Kanban to your home screen"
                      : "Use browser menu then Install app"}
                  </div>
                </div>
              </div>
              {pwaInstall.canInstall && (
                <button
                  type="button"
                  onClick={() => void pwaInstall.promptInstall()}
                  className="pressable shrink-0 flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-teal text-on-brand text-[12px] font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install</span>
                </button>
              )}
            </div>

            {/* Offline Brief Queue Card */}
            <div className="p-4 rounded-xl border border-line bg-surface flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-ink">
                  Offline Brief Queue ({queuedBriefs.length})
                </div>
                <div className="text-[12px] text-ink-secondary">
                  Briefs added offline extract automatically when online.
                </div>
              </div>
              {queuedBriefs.length > 0 && (
                <button
                  type="button"
                  onClick={onProcessOfflineQueue}
                  className="pressable shrink-0 flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-teal text-on-brand text-[12px] font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Process</span>
                </button>
              )}
            </div>

            {/* Device BYOK Settings */}
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="pressable w-full p-4 rounded-xl border border-line bg-surface flex items-center justify-between min-h-[56px]"
            >
              <div className="flex items-center gap-3 text-left">
                <Key className="w-4 h-4 text-teal-dark shrink-0" />
                <div>
                  <div className="text-[13px] font-semibold text-ink">AI Model & API Key (BYOK)</div>
                  <div className="text-[12px] text-ink-secondary">
                    Configure Gemini, OpenAI, or Anthropic key on this phone
                  </div>
                </div>
              </div>
              <span className="text-[12px] font-bold text-teal-dark">Edit</span>
            </button>

            <CloudSyncPanel
              sync={sync}
              onWorkspaceImported={onWorkspaceImported}
              onToast={onToast}
            />

            {/* Appearance (Light / Dark / System) */}
            <div className="p-4 rounded-xl border border-line bg-surface space-y-2.5">
              <div className="text-[13px] font-bold text-ink">Appearance</div>
              <SlidingSegmented
                value={themePref}
                onChange={onChangeThemePref}
                options={[
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                  { value: "system", label: "System" },
                ]}
              />
            </div>

            {/* Study & Gap Reminders */}
            <div className="p-4 rounded-xl border border-line bg-surface space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-ink">Study reminders</div>
                  <div className="text-[11px] text-ink-subtle">
                    Alert before sessions while app is open
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.reminders.enabled}
                  aria-label="Study reminders"
                  onClick={() => void handleToggleReminders()}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    prefs.reminders.enabled ? "bg-teal" : "bg-line-strong"
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-surface transition-transform ${
                      prefs.reminders.enabled ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {reminderHint && (
                <p className="text-[11px] font-medium text-danger-ink">{reminderHint}</p>
              )}

              <div className="border-t border-line pt-3 flex items-center justify-between gap-3">
                <span className="text-[12px] font-semibold text-ink">Lead time</span>
                <div className="flex items-center gap-1.5">
                  {LEAD_MINUTE_OPTIONS.map((m) => {
                    const active = prefs.reminders.leadMinutes === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updatePrefs({ reminders: { leadMinutes: m } })}
                        className={`pressable min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold transition-colors ${
                          active
                            ? "bg-teal text-on-brand"
                            : "bg-muted text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {m}m
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-line pt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">Free-gap nudges</div>
                  <div className="text-[11px] text-ink-subtle">Alert when a 30m+ gap opens</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.reminders.gapAlerts}
                  aria-label="Free-gap nudges"
                  onClick={() =>
                    updatePrefs({ reminders: { gapAlerts: !prefs.reminders.gapAlerts } })
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    prefs.reminders.gapAlerts ? "bg-teal" : "bg-line-strong"
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-surface transition-transform ${
                      prefs.reminders.gapAlerts ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="border-t border-line pt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">Morning summary</div>
                  <div className="text-[11px] text-ink-subtle">Daily 8:00 AM study count</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.reminders.morningPlan}
                  aria-label="Morning summary"
                  onClick={() =>
                    updatePrefs({ reminders: { morningPlan: !prefs.reminders.morningPlan } })
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    prefs.reminders.morningPlan ? "bg-teal" : "bg-line-strong"
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-surface transition-transform ${
                      prefs.reminders.morningPlan ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="border-t border-line pt-3 flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-ink">Quiet hours</span>
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-ink-secondary">
                  <input
                    type="time"
                    aria-label="Quiet hours start"
                    value={prefs.reminders.quietStart}
                    onChange={(e) =>
                      e.target.value &&
                      updatePrefs({ reminders: { quietStart: e.target.value } })
                    }
                    className="px-2 py-1 rounded-lg border border-line bg-muted text-ink outline-none"
                  />
                  <span>-</span>
                  <input
                    type="time"
                    aria-label="Quiet hours end"
                    value={prefs.reminders.quietEnd}
                    onChange={(e) =>
                      e.target.value &&
                      updatePrefs({ reminders: { quietEnd: e.target.value } })
                    }
                    className="px-2 py-1 rounded-lg border border-line bg-muted text-ink outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Focus Timer Defaults */}
            <div className="p-4 rounded-xl border border-line bg-surface space-y-2.5">
              <div>
                <div className="text-[13px] font-bold text-ink">Focus timer defaults</div>
                <div className="text-[11px] text-ink-subtle">
                  Saved on this device for every focus block
                </div>
              </div>
              <FocusToggles />
            </div>

            {/* Share Target Hint */}
            <div className="p-3.5 rounded-xl border border-teal bg-teal-soft space-y-1">
              <div className="text-[12px] font-bold text-teal-dark">
                Share briefs from WhatsApp or Drive
              </div>
              <p className="text-[11px] text-ink leading-relaxed">
                Use your phone's Share menu on any PDF or text brief to open it straight in Prism Kanban.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Fixed 5-Slot Bottom Tab Bar: Today | Timetable | + | Boards | Sync */}
      <nav
        aria-label="Primary navigation"
        className="shrink-0 border-t border-line bg-muted px-2 pt-1.5 pb-safe flex items-center justify-around"
      >
        {(
          [
            { id: "today", label: "Today", Icon: Calendar },
            { id: "timetable", label: "Timetable", Icon: Clock },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onChangeTab(id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[60px] min-h-[52px] rounded-xl text-[11px] font-semibold transition-colors ${
                active ? "text-teal-dark" : "text-ink-secondary hover:text-ink"
              }`}
            >
              {active && <span className="absolute top-0.5 w-5 h-0.5 rounded-full bg-teal" />}
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}

        {/* Center Circular Mint + FAB */}
        <button
          type="button"
          onClick={onOpenImport}
          className="pressable relative -mt-4 w-12 h-12 rounded-full bg-teal text-on-brand ring-4 ring-canvas flex items-center justify-center"
          aria-label="Import Brief or Lecture Audio"
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
          {queuedBriefs.length > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-lemon text-[#1f1900] text-[10px] font-bold flex items-center justify-center">
              {queuedBriefs.length}
            </span>
          )}
        </button>

        {(
          [
            { id: "boards", label: "Boards", Icon: Kanban },
            { id: "sync", label: "Sync", Icon: Cloud },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onChangeTab(id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[60px] min-h-[52px] rounded-xl text-[11px] font-semibold transition-colors ${
                active ? "text-teal-dark" : "text-ink-secondary hover:text-ink"
              }`}
            >
              {active && <span className="absolute top-0.5 w-5 h-0.5 rounded-full bg-teal" />}
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

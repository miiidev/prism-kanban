import { useMemo, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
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
  Search,
  Smartphone,
  Sun,
  X,
} from "lucide-react";
import { COURSE_COLORS, pickCourseColor } from "../lib/lapang/courseColors";
import type { WeekdayIndex } from "../lib/lapang/dates";
import type { PlanRecord, TimetableData } from "../lib/lapang/schedule/types";
import { LEAD_MINUTE_OPTIONS, type ThemePref, updatePrefs, usePrefs } from "../lib/prefs";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import { useModalPresence } from "../lib/useAnimatedPresence";
import { usePwaInstall } from "../lib/web/usePwaInstall";
import type {
  AiSettingsView,
  BoardData,
  FolderKind,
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
  onCreateFolder?: (parentId: string | null, name: string, kind: FolderKind) => Promise<void>;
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

function collectCourseGroups(nodes: FolderNode[]): Array<{
  course: FolderNode;
  boards: Array<{ board: FolderNode; topicName: string }>;
}> {
  const groups: Array<{
    course: FolderNode;
    boards: Array<{ board: FolderNode; topicName: string }>;
  }> = [];

  const gatherBoards = (node: FolderNode, topicName: string, out: Array<{ board: FolderNode; topicName: string }>) => {
    if (node.kind === "assignment") {
      out.push({ board: node, topicName });
      return;
    }
    const nextTopic = node.kind === "topic" ? node.name : topicName;
    for (const child of node.children) {
      gatherBoards(child, nextTopic, out);
    }
  };

  for (const root of nodes) {
    const boards: Array<{ board: FolderNode; topicName: string }> = [];
    if (root.kind === "assignment") {
      boards.push({ board: root, topicName: "Board" });
    } else {
      for (const ch of root.children) gatherBoards(ch, root.name, boards);
    }
    groups.push({ course: root, boards });
  }
  return groups;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return `${months[m] ?? parts[1]} ${d}`;
}

export function MobileShell({
  activeTab,
  onChangeTab,
  theme,
  themePref: _themePref,
  onToggleTheme,
  onChangeThemePref: _onChangeThemePref,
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
  onCreateFolder,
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
  const [boardPickerOpen, setBoardPickerOpen] = useState(false);
  const [boardFilter, setBoardFilter] = useState("");
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [newCourseName, setNewCourseName] = useState("");
  const boardPickerPresence = useModalPresence(boardPickerOpen, 180);
  const [backupOpen, setBackupOpen] = useState(false);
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
  const courseGroups = useMemo(() => collectCourseGroups(tree), [tree]);
  const activeBoardLabel =
    assignmentOptions.find((o) => o.id === activeFolderId)?.label ??
    board?.folder.name ??
    (assignmentOptions.length === 0 ? "No assignments yet" : "Select a board");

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
      : sync.status === "error"
      ? "Sync Error"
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
                : sync.status === "error"
                ? "bg-danger-soft border-danger text-danger-ink"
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
      <main key={activeTab} className="flex-1 flex flex-col min-h-0 overflow-hidden anim-view-enter">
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
            {/* Assignment Board Picker Trigger + Goal-Gradient Bar */}
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-ink-secondary">
                Assignment board
              </span>
              <button
                type="button"
                onClick={() => setBoardPickerOpen(true)}
                className="pressable w-full px-3.5 py-2.5 rounded-xl border border-line-strong bg-surface text-[14px] font-semibold text-ink flex flex-col gap-2"
              >
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="truncate">{activeBoardLabel}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {board && board.tasks.length > 0 && (
                      <span className="font-mono text-[11px] font-bold text-teal-dark">
                        {board.tasks.filter((t) => t.column_id === board.columns.find((c) => c.name.toLowerCase() === "done")?.id).length}/{board.tasks.length} ·{" "}
                        {Math.round(
                          (board.tasks.filter((t) => t.column_id === board.columns.find((c) => c.name.toLowerCase() === "done")?.id).length /
                            board.tasks.length) *
                            100
                        )}
                        %
                      </span>
                    )}
                    <ChevronDown className="w-4 h-4 text-ink-subtle" />
                  </div>
                </div>
                {board && board.tasks.length > 0 && (
                  <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (board.tasks.filter((t) => t.column_id === board.columns.find((c) => c.name.toLowerCase() === "done")?.id).length /
                            board.tasks.length) *
                            100
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </button>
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
            <div key={activeCol?.id ?? "col"} className="space-y-2.5 anim-view-enter">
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
                        className="-ml-2 -my-1.5 shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center"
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
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-ink-subtle whitespace-nowrap">
                        <span>{task.priority}</span>
                        <span>· {task.estimated_minutes || 45}m</span>
                        {task.due_date && <span>· {formatShortDate(task.due_date)}</span>}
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
            {/* Single Unified Cloud Sync Card */}
            <div className="p-4 rounded-2xl border border-line bg-surface space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-bold text-ink">Cloud Sync</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    sync.user
                      ? "bg-teal-soft text-teal-dark"
                      : "bg-muted text-ink-subtle"
                  }`}
                >
                  {sync.user ? "Connected" : "Device-only"}
                </span>
              </div>

              {sync.user ? (
                <div className="space-y-3">
                  <div className="space-y-0.5">
                    <div className="text-[12px] text-ink-secondary truncate">
                      Signed in as <strong className="text-ink">{sync.user.email ?? sync.user.uid}</strong>
                    </div>
                    <div
                      className={`text-[11px] ${
                        sync.status === "error" ? "text-danger-ink font-medium" : "text-ink-subtle"
                      }`}
                    >
                      {sync.status === "syncing"
                        ? "Syncing changes..."
                        : sync.status === "offline"
                        ? "Offline · changes will auto-sync when online"
                        : sync.status === "error"
                        ? sync.error ?? "Sync error"
                        : sync.lastSyncedAt
                        ? `Changes sync automatically in real time · ${new Date(sync.lastSyncedAt).toLocaleTimeString()}`
                        : "Changes sync automatically in real time."}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void sync.syncNow()}
                      className={`pressable flex-1 flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl text-[12px] font-bold ${
                        sync.status === "error"
                          ? "bg-teal text-on-brand"
                          : "border border-line bg-muted text-ink-secondary hover:text-ink"
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${sync.status === "syncing" ? "animate-spin" : ""}`} />
                      <span>{sync.status === "error" ? "Retry sync" : "Sync now"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void sync.signOutUser()}
                      className="pressable flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-line bg-muted text-[12px] font-semibold text-ink-secondary hover:text-ink"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[12px] text-ink-secondary leading-relaxed">
                    {sync.configured
                      ? "Sign in to sync boards, timetable, and focus sessions across PC and phone."
                      : "Local IndexedDB storage active on this device."}
                  </p>
                  {sync.configured && (
                    <>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="pressable w-full min-h-[44px] rounded-xl bg-teal text-on-brand text-[13px] font-bold flex items-center justify-center gap-2"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>Sign in or Create account</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="w-full text-center text-[12px] font-semibold text-teal-dark hover:underline py-0.5"
                      >
                        Use Google or email & password
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Grouped Device Settings Card (Above the fold) */}
            <div className="rounded-2xl border border-line bg-surface divide-y divide-line">
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="pressable w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Key className="w-4 h-4 text-teal-dark shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink">AI Model & API Keys</div>
                    <div className="text-[11px] text-ink-subtle truncate">
                      {aiSettings?.profiles.find((p) => p.id === aiSettings.active_profile_id)?.label ?? "Google Gemini"} · {aiSettings?.profiles.length ?? 1} saved
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg border border-line bg-canvas text-[11px] font-semibold text-teal-dark shrink-0">
                  Edit
                </span>
              </button>

              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-ink">
                    Offline Brief Queue
                  </div>
                  <div className="text-[11px] text-ink-subtle">
                    {queuedBriefs.length === 0
                      ? "0 briefs waiting to extract"
                      : `${queuedBriefs.length} brief(s) ready to extract`}
                  </div>
                </div>
                {queuedBriefs.length > 0 ? (
                  <button
                    type="button"
                    onClick={onProcessOfflineQueue}
                    className="pressable shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal text-on-brand text-[11px] font-bold"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Process</span>
                  </button>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg border border-line bg-canvas font-mono text-[11px] font-semibold text-ink-subtle shrink-0">
                    0
                  </span>
                )}
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Smartphone className="w-4 h-4 text-teal-dark shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink">
                      {pwaInstall.isStandalone ? "Installed as Mobile App ✓" : "Install Mobile App"}
                    </div>
                    <div className="text-[11px] text-ink-subtle truncate">
                      {pwaInstall.isStandalone
                        ? "Running standalone with offline cache"
                        : pwaInstall.isIos
                        ? "In Safari, tap Share then Add to Home Screen"
                        : pwaInstall.canInstall
                        ? "Add Prism Kanban to home screen"
                        : "Use browser menu then Install app"}
                    </div>
                  </div>
                </div>
                {pwaInstall.canInstall && (
                  <button
                    type="button"
                    onClick={() => void pwaInstall.promptInstall()}
                    className="pressable shrink-0 px-2.5 py-1 rounded-lg bg-teal text-on-brand text-[11px] font-bold"
                  >
                    Install
                  </button>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setBackupOpen((v) => !v)}
                  className="pressable w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-ink">JSON Backup & Migration</div>
                    <div className="text-[11px] text-ink-subtle">
                      Export or import workspace / Lapang
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg border border-line bg-canvas text-[11px] font-semibold text-teal-dark shrink-0">
                    {backupOpen ? "Hide" : "Open"}
                  </span>
                </button>

                {backupOpen && (
                  <div className="anim-view-enter px-4 pb-4">
                    <CloudSyncPanel
                      sync={sync}
                      onWorkspaceImported={onWorkspaceImported}
                      onToast={onToast}
                      hideAuthCard
                    />
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] text-ink-subtle px-1">
              API keys stay strictly on this phone and never sync to cloud.
            </p>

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
              className={`pressable relative flex flex-col items-center justify-center gap-0.5 min-w-[60px] min-h-[52px] rounded-xl text-[11px] font-semibold transition-colors ${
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
              className={`pressable relative flex flex-col items-center justify-center gap-0.5 min-w-[60px] min-h-[52px] rounded-xl text-[11px] font-semibold transition-colors ${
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
      {/* MS6 · Mobile Course & Board Picker Bottom Sheet */}
      {boardPickerPresence.mounted && (
        <div
          className={`${boardPickerPresence.closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-end justify-center`}
          style={{ backgroundColor: "rgba(6, 20, 14, 0.35)" }}
          onClick={() => setBoardPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Switch Board"
            className={`${boardPickerPresence.closing ? "anim-sheet-down" : "anim-sheet-up"} w-full max-w-md max-h-[82dvh] flex flex-col rounded-t-[24px] border-t border-line bg-surface px-5 pt-3 pb-6 space-y-3.5 shadow-modal overflow-y-auto`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center">
              <div className="w-9 h-1 rounded-full bg-line-strong" />
            </div>

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold text-ink">Switch Board</h2>
              <div className="flex items-center gap-1.5">
                {onCreateFolder && (
                  <button
                    type="button"
                    onClick={() => setCreatingCourse((v) => !v)}
                    className="pressable px-2.5 py-1 rounded-lg border border-teal bg-teal-soft text-teal-dark text-[11px] font-bold"
                  >
                    + New
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBoardPickerOpen(false)}
                  className="p-1.5 rounded-lg text-ink-subtle hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-line bg-canvas">
              <Search className="w-3.5 h-3.5 text-ink-subtle shrink-0" />
              <input
                value={boardFilter}
                onChange={(e) => setBoardFilter(e.target.value)}
                placeholder="Filter courses or boards..."
                className="w-full bg-transparent text-[13px] text-ink placeholder:text-ink-subtle outline-none"
              />
            </div>

            {creatingCourse && onCreateFolder && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCourseName.trim()) return;
                  await onCreateFolder(null, newCourseName.trim(), "course");
                  setNewCourseName("");
                  setCreatingCourse(false);
                }}
                className="flex items-center gap-2"
              >
                <input
                  autoFocus
                  value={newCourseName}
                  onChange={(e) => setNewCourseName(e.target.value)}
                  placeholder="New course name (e.g. CS201)..."
                  className="flex-1 px-3 py-2 rounded-xl border border-teal bg-canvas text-[13px] text-ink outline-none"
                />
                <button
                  type="submit"
                  className="pressable px-3 py-2 rounded-xl bg-teal text-on-brand text-xs font-bold"
                >
                  Create
                </button>
              </form>
            )}

            <div className="space-y-3.5">
              {courseGroups
                .filter((g) => {
                  const q = boardFilter.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    g.course.name.toLowerCase().includes(q) ||
                    g.boards.some((b) => b.board.name.toLowerCase().includes(q))
                  );
                })
                .map(({ course, boards }) => {
                  const pal = COURSE_COLORS[pickCourseColor(course.name)];
                  return (
                    <div key={course.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold shrink-0"
                            style={{
                              backgroundColor: pal.bg,
                              borderColor: pal.border,
                              color: pal.ink,
                            }}
                          >
                            {course.name.split(" ")[0].slice(0, 6)}
                          </span>
                          <span className="text-[13px] font-bold text-ink truncate">
                            {course.name}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectFolder(course.id);
                            setBoardPickerOpen(false);
                          }}
                          className="text-[11px] font-semibold text-teal-dark shrink-0"
                        >
                          Rollup ▸
                        </button>
                      </div>

                      {boards.map(({ board: b, topicName }) => {
                        const active = b.id === activeFolderId;
                        const pct = b.total_tasks > 0 ? Math.round((b.done_tasks / b.total_tasks) * 100) : 0;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              onSelectFolder(b.id);
                              setBoardColIndex(0);
                              setBoardPickerOpen(false);
                            }}
                            className={`pressable w-full p-3 rounded-xl border flex flex-col gap-2 text-left ${
                              active
                                ? "border-teal bg-teal-soft"
                                : "border-line bg-canvas hover:bg-muted"
                            }`}
                          >
                            <div className="w-full flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[13px] font-bold text-ink truncate">
                                  {b.name}
                                </div>
                                <div
                                  className={`text-[11px] truncate ${
                                    active ? "text-teal-dark" : "text-ink-subtle"
                                  }`}
                                >
                                  {topicName}
                                  {b.due_date ? ` · Due ${formatShortDate(b.due_date)}` : ""}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-md border border-line bg-surface font-mono text-[10px] font-bold text-ink-secondary">
                                  {b.done_tasks}/{b.total_tasks} · {pct}%
                                </span>
                                {active && <Check className="w-3.5 h-3.5 text-teal-dark" />}
                              </div>
                            </div>
                            {b.total_tasks > 0 && (
                              <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-teal transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

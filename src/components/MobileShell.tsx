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
  Moon,
  Play,
  Plus,
  RefreshCw,
  Smartphone,
  Sun,
} from "lucide-react";
import type { WeekdayIndex } from "../lib/lapang/dates";
import type { PlanRecord, TimetableData } from "../lib/lapang/schedule/types";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import { usePwaInstall } from "../lib/web/usePwaInstall";
import type {
  BoardData,
  FolderNode,
  QueuedBriefItem,
  ScheduledSession,
  Task,
  ThemeMode,
} from "../types";
import { CloudSyncPanel } from "./CloudSyncPanel";
import { ScheduleView } from "./ScheduleView";
import { TimetableView } from "./TimetableView";

export type MobileTab = "today" | "timetable" | "boards" | "sync";

interface MobileShellProps {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  sync: CloudSyncState;
  plans: PlanRecord[];
  timetable: TimetableData;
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
  onSelectTask: (task: Task) => void;
  onMoveTask: (taskId: string, targetColId: string, newOrder: number) => Promise<void>;
  onToggleDone: (task: Task) => Promise<void>;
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
  onToggleTheme,
  sync,
  plans,
  timetable,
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
  onSelectTask,
  onMoveTask,
  onToggleDone,
  onProcessOfflineQueue,
  onWorkspaceImported,
  onToast,
}: MobileShellProps) {
  const [boardColIndex, setBoardColIndex] = useState(0);
  const pwaInstall = usePwaInstall();

  const assignmentOptions = useMemo(() => collectAssignments(tree), [tree]);

  const title =
    activeTab === "today"
      ? "Today"
      : activeTab === "timetable"
      ? "Timetable"
      : activeTab === "boards"
      ? "Boards"
      : "Sync & Settings";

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

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--color-bg-canvas)" }}
    >
      {/* Flat 52px Mobile Header */}
      <header
        className="h-[52px] shrink-0 flex items-center justify-between px-4 border-b"
        style={{
          backgroundColor: "var(--color-bg-chrome)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base font-semibold truncate" style={{ color: "var(--color-text-primary)" }}>
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {pwaInstall.canInstall && (
            <button
              type="button"
              onClick={() => void pwaInstall.promptInstall()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold"
              style={{
                backgroundColor: "var(--color-accent-primary)",
                color: "var(--color-text-on-accent)",
              }}
            >
              <Download className="w-3 h-3" />
              <span>Install</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onChangeTab("sync")}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium"
            style={{
              backgroundColor:
                sync.status === "synced" ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
              borderColor:
                sync.status === "synced" ? "var(--color-border-accent)" : "var(--color-border-subtle)",
              color:
                sync.status === "synced" ? "var(--color-accent-text)" : "var(--color-text-secondary)",
            }}
          >
            {sync.status === "offline" ? (
              <CloudOff className="w-3 h-3" />
            ) : (
              <Cloud className="w-3 h-3" />
            )}
            <span>{syncLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg border min-h-[36px] min-w-[36px] flex items-center justify-center"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-secondary)",
            }}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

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
            onSaveTimetable={onSaveTimetable}
            onToast={onToast}
          />
        )}

        {activeTab === "boards" && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {/* Assignment Picker */}
            <select
              value={activeFolderId ?? ""}
              onChange={(e) => {
                onSelectFolder(e.target.value || null);
                setBoardColIndex(0);
              }}
              className="w-full px-3 py-2.5 rounded-xl border text-xs font-medium outline-none min-h-[44px]"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-default)",
                color: "var(--color-text-primary)",
              }}
            >
              {assignmentOptions.length === 0 ? (
                <option value="">No assignments yet — tap + to add</option>
              ) : (
                assignmentOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>

            {/* Segmented Column Picker (To Do | Doing | Done) */}
            {activeColumns.length > 0 && (
              <div
                className="flex items-center p-1 rounded-xl border gap-1"
                style={{
                  backgroundColor: "var(--color-bg-chrome)",
                  borderColor: "var(--color-border-subtle)",
                }}
              >
                {activeColumns.map((col, idx) => {
                  const active = col.id === activeCol?.id;
                  const count = (board?.tasks ?? []).filter((t) => t.column_id === col.id).length;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setBoardColIndex(idx)}
                      className="flex-1 py-2 rounded-lg text-xs font-medium min-h-[40px] transition-colors"
                      style={{
                        backgroundColor: active ? "var(--color-bg-surface)" : "transparent",
                        color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
                      }}
                    >
                      {col.name} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Single-column Task List */}
            <div className="space-y-2">
              {activeColTasks.map((task) => {
                const isDone = (activeCol?.name ?? "").toLowerCase() === "done";
                return (
                  <div
                    key={task.id}
                    onClick={() => onSelectTask(task)}
                    className="p-3.5 rounded-xl border space-y-2.5"
                    style={{
                      backgroundColor: "var(--color-bg-surface)",
                      borderColor: "var(--color-border-subtle)",
                    }}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleDone(task);
                        }}
                        className="mt-0.5 shrink-0"
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5" style={{ color: "var(--color-accent-text)" }} />
                        ) : (
                          <Circle className="w-5 h-5" style={{ color: "var(--color-text-muted)" }} />
                        )}
                      </button>
                      <span
                        className="flex-1 text-[13px] font-medium leading-snug"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        {task.title}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-2 text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                        <span>{task.priority}</span>
                        <span>· {task.estimated_minutes || 45}m</span>
                        {task.due_date && <span>· {task.due_date.slice(5)}</span>}
                      </div>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {activeColumns.length > 1 && (
                          <select
                            value={task.column_id}
                            onChange={(e) => onMoveTask(task.id, e.target.value, 0)}
                            className="px-2 py-1 rounded-md border text-[11px] outline-none"
                            style={{
                              backgroundColor: "var(--color-bg-chrome)",
                              borderColor: "var(--color-border-subtle)",
                              color: "var(--color-text-secondary)",
                            }}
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
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold"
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
                    </div>
                  </div>
                );
              })}

              {activeColTasks.length === 0 && (
                <div className="py-8 text-center text-xs" style={{ color: "var(--color-text-muted)" }}>
                  No tasks in {activeCol?.name ?? "this column"}.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "sync" && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Install Mobile App (PWA) */}
            <div
              className="p-4 rounded-xl border flex items-center justify-between gap-3"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: pwaInstall.canInstall ? "var(--color-border-accent)" : "var(--color-border-subtle)",
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Smartphone className="w-4 h-4 shrink-0" style={{ color: "var(--color-accent-text)" }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    {pwaInstall.isStandalone ? "Installed as Mobile App ✓" : "Install Mobile App"}
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    {pwaInstall.isStandalone
                      ? "Running standalone with offline cache"
                      : pwaInstall.isIos
                      ? "In Safari, tap Share (↑) → Add to Home Screen"
                      : pwaInstall.canInstall
                      ? "Add Prism Kanban to your home screen"
                      : "Use browser menu (⋮) → Install app / Add to Home Screen"}
                  </div>
                </div>
              </div>
              {pwaInstall.canInstall && (
                <button
                  type="button"
                  onClick={() => void pwaInstall.promptInstall()}
                  className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--color-accent-primary)",
                    color: "var(--color-text-on-accent)",
                  }}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install</span>
                </button>
              )}
            </div>

            {/* Offline Brief Queue Card */}
            <div
              className="p-4 rounded-xl border space-y-2.5"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    Offline Brief Queue ({queuedBriefs.length})
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    Briefs added offline are stored locally and extracted when online.
                  </div>
                </div>
                {queuedBriefs.length > 0 && (
                  <button
                    type="button"
                    onClick={onProcessOfflineQueue}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold"
                    style={{
                      backgroundColor: "var(--color-accent-primary)",
                      color: "var(--color-text-on-accent)",
                    }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Process</span>
                  </button>
                )}
              </div>
            </div>

            {/* Device BYOK Settings */}
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="w-full p-4 rounded-xl border flex items-center justify-between"
              style={{
                backgroundColor: "var(--color-bg-surface)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="flex items-center gap-2.5 text-left">
                <Key className="w-4 h-4" style={{ color: "var(--color-accent-text)" }} />
                <div>
                  <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    AI Model & API Key (BYOK)
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    Configure Gemini/OpenAI/Anthropic key on this phone
                  </div>
                </div>
              </div>
              <span className="text-xs font-medium" style={{ color: "var(--color-accent-text)" }}>
                Edit
              </span>
            </button>

            <CloudSyncPanel
              sync={sync}
              onWorkspaceImported={onWorkspaceImported}
              onToast={onToast}
            />
          </div>
        )}
      </main>

      {/* Fixed 5-Slot Bottom Tab Bar: Today | Timetable | + | Boards | Sync */}
      <nav
        className="shrink-0 border-t px-2 pt-1.5 pb-safe flex items-center justify-around"
        style={{
          backgroundColor: "var(--color-bg-chrome)",
          borderColor: "var(--color-border-subtle)",
        }}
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
              onClick={() => onChangeTab(id)}
              className="flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[48px] rounded-lg text-[11px] font-medium"
              style={{
                color: active ? "var(--color-accent-text)" : "var(--color-text-secondary)",
              }}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}

        {/* Center Circular Mint + FAB */}
        <button
          type="button"
          onClick={onOpenImport}
          className="relative -mt-3 w-12 h-12 rounded-full flex items-center justify-center transition-transform active:scale-95"
          style={{
            backgroundColor: "var(--color-accent-primary)",
            color: "var(--color-text-on-accent)",
          }}
          aria-label="Add Brief"
        >
          <Plus className="w-6 h-6" />
          {queuedBriefs.length > 0 && (
            <span
              className="absolute -top-1 -right-1 w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-lemon)", color: "#1f1900" }}
            >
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
              onClick={() => onChangeTab(id)}
              className="flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[48px] rounded-lg text-[11px] font-medium"
              style={{
                color: active ? "var(--color-accent-text)" : "var(--color-text-secondary)",
              }}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

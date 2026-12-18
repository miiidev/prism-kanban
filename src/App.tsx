import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, isTauri, offlineBriefQueue, toggleWindowFullscreen } from "./api/client";
import { AuthScreen } from "./components/AuthScreen";
import { BreadcrumbBar } from "./components/BreadcrumbBar";
import { DESKTOP_AUTH_STORAGE_KEY, DesktopAuthBridge } from "./components/DesktopAuthBridge";
import { FocusView } from "./components/FocusView";
import { FolderDrawer } from "./components/FolderDrawer";
import { FolderGridView } from "./components/FolderGridView";
import { ImportBriefModal } from "./components/ImportBriefModal";
import { KanbanBoard } from "./components/KanbanBoard";
import { CheckinSheet } from "./components/lapang/CheckinSheet";
import { ReminderScheduler } from "./components/lapang/ReminderScheduler";
import { MobileShell, type MobileTab } from "./components/MobileShell";
import { ScheduleView } from "./components/ScheduleView";
import { SettingsModal } from "./components/SettingsModal";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { TaskDetailDrawer } from "./components/TaskDetailDrawer";
import { TimetableView } from "./components/TimetableView";
import {
  DEFAULT_TIMETABLE,
  lapangPlansToSessions,
  parseTimetableJson,
  prismToLapangPlans,
} from "./lib/lapang/bridge";
import { getNowTimeMY, getTodayMY, type WeekdayIndex } from "./lib/lapang/dates";
import { reshuffleAllPlans } from "./lib/lapang/schedule/multiPlan";
import type { PlanRecord, TimetableData } from "./lib/lapang/schedule/types";
import {
  PREFS_STORAGE_KEY,
  resolveTheme,
  type ThemePref,
  updatePrefs,
  usePrefs,
} from "./lib/prefs";
import { useCloudSync } from "./lib/sync/syncEngine";
import { useAnimatedPresence } from "./lib/useAnimatedPresence";
import type {
  AiSettingsView,
  AppMode,
  BoardData,
  FolderKind,
  FolderNode,
  Priority,
  QueuedBriefItem,
  ScheduledSession,
  Task,
  ThemeMode,
  UpcomingDeadline,
} from "./types";

function findNodeAndPath(
  nodes: FolderNode[],
  targetId: string,
  trail: FolderNode[] = []
): { node: FolderNode; path: FolderNode[] } | null {
  for (const n of nodes) {
    const nextTrail = [...trail, n];
    if (n.id === targetId) return { node: n, path: nextTrail };
    const found = findNodeAndPath(n.children, targetId, nextTrail);
    if (found) return found;
  }
  return null;
}

export function App() {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );

  const [mode, setMode] = useState<AppMode>(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
      ? "schedule"
      : "boards"
  );
  const [mobileTab, setMobileTab] = useState<MobileTab>("today");

  const [tree, setTree] = useState<FolderNode[]>([]);
  const [deadlines, setDeadlines] = useState<UpcomingDeadline[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [timetable, setTimetable] = useState<TimetableData>(DEFAULT_TIMETABLE);
  const [sessions, setSessions] = useState<ScheduledSession[]>([]);

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [isRollup, setIsRollup] = useState(false);
  const [board, setBoard] = useState<BoardData | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [clipboardSnip, setClipboardSnip] = useState<string | null>(null);
  const [sharedText, setSharedText] = useState<string | null>(null);
  const [sharedFile, setSharedFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"ai" | "sync" | "prefs">("ai");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [activeFocus, setActiveFocus] = useState<{
    task: Task;
    session?: ScheduledSession;
  } | null>(null);

  const [queuedBriefs, setQueuedBriefs] = useState<QueuedBriefItem[]>([]);
  const [aiSettings, setAiSettings] = useState<AiSettingsView | null>(null);
  const prefs = usePrefs();
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false
  );
  const theme: ThemeMode = useMemo(() => {
    if (prefs.theme === "light" || prefs.theme === "dark") return prefs.theme;
    return systemDark ? "dark" : "light";
  }, [prefs.theme, systemDark]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [guestMode, setGuestMode] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("prism.auth.guest") === "1";
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<{
    message: string;
    onUndo?: () => void | Promise<void>;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const themeInitializedRef = useRef(false);
  const focusPresence = useAnimatedPresence(activeFocus, 180);
  const toastPresence = useAnimatedPresence(toast, 165);

  const showToast = useCallback(
    (msg: string, undo?: { onUndo: () => void | Promise<void> }) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ message: msg, onUndo: undo?.onUndo });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, undo ? 5000 : 3200);
    },
    []
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const listener = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", listener);

    const colorMq = window.matchMedia("(prefers-color-scheme: dark)");
    const colorListener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    colorMq.addEventListener("change", colorListener);

    return () => {
      mq.removeEventListener("change", listener);
      colorMq.removeEventListener("change", colorListener);
    };
  }, []);

  useEffect(() => {
    if (!themeInitializedRef.current) {
      themeInitializedRef.current = true;
      document.documentElement.dataset.theme = theme;
      return;
    }
    const root = document.documentElement;
    root.setAttribute("data-theme-switching", "");
    root.dataset.theme = theme;
    void root.offsetHeight;
    const raf = requestAnimationFrame(() => {
      root.removeAttribute("data-theme-switching");
    });
    return () => cancelAnimationFrame(raf);
  }, [theme]);

  const refreshScheduleData = useCallback(async () => {
    const [tasksList, ttRec, sessList] = await Promise.all([
      api.getAllTasksForScheduling(),
      api.getTimetable(),
      api.getScheduledSessions(),
    ]);
    setAllTasks(tasksList);
    setTimetable(parseTimetableJson(ttRec?.data_json));
    setSessions(sessList);
    return { tasksList, tt: parseTimetableJson(ttRec?.data_json), sessList };
  }, []);

  const refreshTree = useCallback(async () => {
    const [t, dl] = await Promise.all([api.getFolderTree(), api.getUpcomingDeadlines()]);
    setTree(t);
    setDeadlines(dl);
    return t;
  }, []);

  const refreshBoard = useCallback(async (folderId: string, rollup: boolean) => {
    const data = await api.getBoardData(folderId, rollup);
    setBoard(data);
  }, []);

  const reloadWorkspace = useCallback(async () => {
    const [t, sched] = await Promise.all([refreshTree(), refreshScheduleData()]);
    const currentFolderId = activeFolderId;
    if (currentFolderId) {
      const info = findNodeAndPath(t, currentFolderId);
      if (info && (info.node.kind === "assignment" || isRollup)) {
        await refreshBoard(info.node.id, info.node.kind !== "assignment" && isRollup);
      } else if (!info) {
        const fallback = t[0]?.children[0]?.children[0]?.id ?? null;
        setActiveFolderId(fallback);
        setIsRollup(false);
        setBoard(null);
      }
    }
    setSelectedTask((prev) => {
      if (!prev) return null;
      return sched.tasksList.find((tk) => tk.id === prev.id) ?? null;
    });
  }, [activeFolderId, isRollup, refreshBoard, refreshScheduleData, refreshTree]);

  const sync = useCloudSync(reloadWorkspace);

  // Initial load + PWA share_target check
  useEffect(() => {
    (async () => {
      try {
        const [t, settings, savedTheme, sched, queue] = await Promise.all([
          refreshTree(),
          api.getAiSettings(),
          api.getSavedTheme(),
          refreshScheduleData(),
          offlineBriefQueue.list(),
        ]);
        setAiSettings(settings);
        setQueuedBriefs(queue);

        if (window.localStorage.getItem(PREFS_STORAGE_KEY) === null) {
          const initialTheme: ThemeMode = savedTheme ?? "light";
          updatePrefs({ theme: initialTheme });
        }

        const firstAssign = t[0]?.children[0]?.children[0];
        if (firstAssign) {
          setActiveFolderId(firstAssign.id);
        }

        // If no sessions scheduled yet, run deterministic initial schedule
        let currentSessions = sched.sessList;
        if (sched.sessList.length === 0 && sched.tasksList.length > 0) {
          const initPlans = prismToLapangPlans(t, sched.tasksList, []);
          const res = reshuffleAllPlans({
            plans: initPlans,
            timetable: sched.tt,
            today: getTodayMY(),
            now: getNowTimeMY(),
          });
          const nextSessions = lapangPlansToSessions(res.plans);
          if (nextSessions.length > 0) {
            const saved = await api.replaceScheduledSessions(nextSessions);
            setSessions(saved);
            currentSessions = saved;
          }
        }

        // Check PWA share_target handoff (?shared=1 or ?shared=file) and deep-links
        const params = new URLSearchParams(window.location.search);
        const sharedParam = params.get("shared");
        if (sharedParam === "file" && "caches" in window) {
          const cache = await caches.open("prism-share-v1");
          const resp = await cache.match("/__shared_file__");
          if (resp) {
            const rawName = resp.headers.get("X-Shared-Filename") || "shared-brief";
            const fileName = decodeURIComponent(rawName);
            const mimeType = resp.headers.get("Content-Type") || "application/octet-stream";
            const blob = await resp.blob();
            const base64 = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => {
                const resStr = typeof reader.result === "string" ? reader.result : "";
                const commaIdx = resStr.indexOf(",");
                resolve(commaIdx >= 0 ? resStr.slice(commaIdx + 1) : resStr);
              };
              reader.onerror = () => resolve("");
              reader.readAsDataURL(blob);
            });
            await cache.delete("/__shared_file__");
            if (base64) {
              setSharedFile({ name: fileName, mimeType, base64 });
              setImportOpen(true);
            }
          }
          window.history.replaceState({}, "", window.location.pathname);
        } else if (sharedParam === "1" && "caches" in window) {
          const cache = await caches.open("prism-share-v1");
          const resp = await cache.match("/__shared_brief__");
          if (resp) {
            const text = await resp.text();
            await cache.delete("/__shared_brief__");
            if (text.trim()) {
              setSharedText(text);
              setImportOpen(true);
            }
          }
          window.history.replaceState({}, "", window.location.pathname);
        }

        const focusSessionId = params.get("focusSession");
        if (focusSessionId) {
          const matchedSess = currentSessions.find((s) => s.id === focusSessionId);
          const matchedTask = matchedSess
            ? sched.tasksList.find((tk) => tk.id === matchedSess.task_id)
            : undefined;
          if (matchedSess && matchedTask) {
            setActiveFocus({ task: matchedTask, session: matchedSess });
          }
          window.history.replaceState({}, "", window.location.pathname);
        } else if (params.get("tab") === "today") {
          setMobileTab("today");
          setMode("schedule");
          window.history.replaceState({}, "", window.location.pathname);
        }

        setWorkspaceReady(true);
      } catch (e) {
        setWorkspaceReady(true);
        showToast(String(e));
      }
    })();
  }, [refreshScheduleData, refreshTree, showToast]);

  // Listen for online event to prompt offline brief queue processing
  useEffect(() => {
    const onOnline = async () => {
      const q = await offlineBriefQueue.list();
      setQueuedBriefs(q);
      if (q.length > 0) {
        showToast(`Back online: ${q.length} queued brief(s) ready in Sync`);
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [showToast]);

  const activeInfo = useMemo(
    () => (activeFolderId ? findNodeAndPath(tree, activeFolderId) : null),
    [tree, activeFolderId]
  );

  useEffect(() => {
    if (!activeInfo) {
      setBoard(null);
      return;
    }
    const shouldLoadBoard = activeInfo.node.kind === "assignment" || isRollup;
    if (shouldLoadBoard) {
      refreshBoard(activeInfo.node.id, activeInfo.node.kind !== "assignment" && isRollup);
    } else {
      setBoard(null);
    }
  }, [activeInfo, isRollup, refreshBoard]);

  const lapangPlans = useMemo(
    () => prismToLapangPlans(tree, allTasks, sessions),
    [tree, allTasks, sessions]
  );

  const handleSelectFolder = useCallback((folderId: string | null) => {
    setActiveFolderId(folderId);
    setIsRollup(false);
    setSelectedTask(null);
  }, []);

  // Global Hotkeys: B (drawer), F11 (fullscreen), Ctrl+V (native clipboard snip)
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (importOpen) {
          setImportOpen(false);
          return;
        }
        if (selectedTask) {
          setSelectedTask(null);
          return;
        }
        if (drawerOpen) {
          setDrawerOpen(false);
          return;
        }
      }

      if (e.key === "F11") {
        e.preventDefault();
        try {
          const next = await toggleWindowFullscreen();
          setIsFullscreen(next);
        } catch (err) {
          showToast(String(err));
        }
        return;
      }

      if (!inInput && e.key === "?" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "1") {
          setMode("boards");
          setSelectedTask(null);
          return;
        }
        if (e.key === "2") {
          setMode("schedule");
          setSelectedTask(null);
          return;
        }
        if (e.key === "3") {
          setMode("timetable");
          setSelectedTask(null);
          return;
        }
      }

      if (!inInput && (e.key === "b" || e.key === "B") && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setDrawerOpen((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && !inInput) {
        try {
          const b64 = await api.readClipboardImage();
          if (b64) {
            e.preventDefault();
            setClipboardSnip(b64);
            setImportOpen(true);
          }
        } catch {
          // Ignore if clipboard isn't an image
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showToast, shortcutsOpen, settingsOpen, importOpen, selectedTask, drawerOpen]);

  const handleChangeThemePref = async (next: ThemePref) => {
    updatePrefs({ theme: next });
    const resolved = resolveTheme(next, isMobile);
    await api.saveTheme(resolved);
  };

  const handleToggleTheme = async () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    await handleChangeThemePref(next);
  };

  const reloadAll = useCallback(async () => {
    await reloadWorkspace();
  }, [reloadWorkspace]);

  const handleReshuffle = useCallback(
    async (overrideTimetable?: TimetableData) => {
      const tt = overrideTimetable ?? timetable;
      const [latestTree, latestTasks, latestSess] = await Promise.all([
        api.getFolderTree(),
        api.getAllTasksForScheduling(),
        api.getScheduledSessions(),
      ]);
      const plans = prismToLapangPlans(latestTree, latestTasks, latestSess);
      const res = reshuffleAllPlans({
        plans,
        timetable: tt,
        today: getTodayMY(),
        now: getNowTimeMY(),
      });
      const nextSessions = lapangPlansToSessions(res.plans);
      const saved = await api.replaceScheduledSessions(nextSessions);
      setSessions(saved);
    },
    [timetable]
  );

  const handleSaveTimetable = async (next: TimetableData) => {
    setTimetable(next);
    await api.saveTimetable(JSON.stringify(next));
    await handleReshuffle(next);
  };

  const handleApplyPlansSessions = async (updatedPlans: PlanRecord[]) => {
    const nextSessions = lapangPlansToSessions(updatedPlans);
    const saved = await api.replaceScheduledSessions(nextSessions);
    setSessions(saved);
  };

  const handleUpdateSessionStatus = async (
    sessionId: string,
    status: "done" | "planned" | "missed"
  ) => {
    await api.updateSessionStatus(sessionId, status);
    await refreshScheduleData();
  };

  const handleMoveSession = async (
    sessionId: string,
    next: { date: string; start: string; end: string }
  ) => {
    const updated = sessions.map((s) =>
      s.id === sessionId
        ? {
            ...s,
            date: next.date,
            start_time: next.start,
            end_time: next.end,
            updated_at: new Date().toISOString(),
            rev: (s.rev ?? 1) + 1,
          }
        : s
    );
    const saved = await api.replaceScheduledSessions(updated);
    setSessions(saved);
  };

  const handleMoveClass = async (
    classId: string,
    next: { day: WeekdayIndex; start: string; end: string }
  ) => {
    const nextTt: TimetableData = {
      ...timetable,
      classes: timetable.classes.map((c) =>
        c.id === classId ? { ...c, day: next.day, start: next.start, end: next.end } : c
      ),
    };
    await handleSaveTimetable(nextTt);
  };

  const handleMoveTask = async (taskId: string, targetColId: string, newOrder: number) => {
    await api.moveTask(taskId, targetColId, newOrder);
    await reloadAll();
  };

  const handleToggleDone = async (task: Task) => {
    if (!board) return;
    const doneCol = board.columns.find((c) => c.name.toLowerCase() === "done");
    const todoCol = board.columns.find((c) => c.name.toLowerCase() === "to do") ?? board.columns[0];
    if (!doneCol || !todoCol) return;
    const prevColId = task.column_id;
    const movingToDone = prevColId !== doneCol.id;
    const targetCol = movingToDone ? doneCol : todoCol;
    await api.moveTask(task.id, targetCol.id, 0);
    await reloadAll();
    showToast(
      movingToDone ? `Marked "${task.title}" done` : `Moved "${task.title}" to ${todoCol.name}`,
      {
        onUndo: async () => {
          await api.moveTask(task.id, prevColId, 0);
          await reloadAll();
        },
      }
    );
  };

  const handleCyclePriority = async (task: Task) => {
    const next: Priority =
      task.priority === "Low" ? "Medium" : task.priority === "Medium" ? "High" : "Low";
    await api.updateTask({ id: task.id, priority: next });
    await reloadAll();
  };

  const handleCompleteFocus = async (task: Task, session?: ScheduledSession) => {
    if (session) {
      await api.updateSessionStatus(session.id, "done");
    }
    const taskBoard = await api.getBoardData(task.folder_id, false);
    const doneCol = taskBoard.columns.find((c) => c.name.toLowerCase() === "done");
    if (doneCol && task.column_id !== doneCol.id) {
      await api.moveTask(task.id, doneCol.id, 0);
    }
    await reloadWorkspace();
    await handleReshuffle();
    const updatedBoard = await api.getBoardData(task.folder_id, false);
    const doneCount = doneCol
      ? updatedBoard.tasks.filter((t) => t.column_id === doneCol.id).length
      : 0;
    return { doneCount, totalCount: updatedBoard.tasks.length };
  };

  const handleRescheduleFocusSession = async (session: ScheduledSession) => {
    await api.updateSessionStatus(session.id, "missed");
    setActiveFocus(null);
    await handleReshuffle();
    showToast("Moved session to a fresh gap");
  };

  const handleProcessOfflineQueue = async () => {
    if (!navigator.onLine) {
      showToast("Still offline. Connect to internet first.");
      return;
    }
    const items = await offlineBriefQueue.list();
    if (items.length === 0) return;
    let processed = 0;
    for (const item of items) {
      try {
        const drafts = await api.extractBrief({
          sourceType: item.sourceType,
          payload: item.payload,
          mimeType: item.mimeType,
          fileName: item.fileName,
          activeFolderId: item.activeFolderId,
          recordingDate: item.recordingDate,
        });
        if (drafts.length > 0) {
          await api.commitExtractedBrief(drafts);
          processed += 1;
        }
        await offlineBriefQueue.remove(item.id);
      } catch (e) {
        showToast(String(e));
        break;
      }
    }
    setQueuedBriefs(await offlineBriefQueue.list());
    if (processed > 0) {
      await reloadWorkspace();
      await handleReshuffle();
      showToast(`Processed ${processed} queued brief(s)`);
    }
  };

  const upNextTitle = useMemo(() => {
    const today = getTodayMY();
    const now = getNowTimeMY();
    const nextSess = sessions.find(
      (s) => s.status !== "done" && (s.date > today || (s.date === today && s.end_time > now))
    );
    if (!nextSess) return null;
    return allTasks.find((t) => t.id === nextSess.task_id)?.title ?? null;
  }, [allTasks, sessions]);

  const focusCourseLabel = useMemo(() => {
    if (!activeFocus) return null;
    const found = findNodeAndPath(tree, activeFocus.task.folder_id);
    return found?.node.name ?? null;
  }, [activeFocus, tree]);

  if (!isTauri() && typeof window !== "undefined") {
    const bridgeParams = new URLSearchParams(window.location.search);
    const combined = bridgeParams.get("desktopAuth");
    let portRaw: string | null = bridgeParams.get("desktopAuthPort");
    let bridgeState: string | null = bridgeParams.get("state");

    if (combined) {
      const dotIdx = combined.indexOf(".");
      if (dotIdx > 0) {
        portRaw = combined.slice(0, dotIdx);
        bridgeState = combined.slice(dotIdx + 1);
      }
    }

    const bridgePort = portRaw ? Number(portRaw) : NaN;
    if (
      Number.isInteger(bridgePort) &&
      bridgePort >= 1024 &&
      bridgePort <= 65535 &&
      bridgeState
    ) {
      try {
        window.sessionStorage.setItem(
          DESKTOP_AUTH_STORAGE_KEY,
          JSON.stringify({ port: bridgePort, state: bridgeState })
        );
      } catch {
        // Ignore storage errors
      }
      return <DesktopAuthBridge port={bridgePort} state={bridgeState} />;
    }

    try {
      const pendingRaw = window.sessionStorage.getItem(DESKTOP_AUTH_STORAGE_KEY);
      if (pendingRaw) {
        const parsed = JSON.parse(pendingRaw) as { port?: unknown; state?: unknown };
        if (
          typeof parsed.port === "number" &&
          Number.isInteger(parsed.port) &&
          parsed.port >= 1024 &&
          parsed.port <= 65535 &&
          typeof parsed.state === "string" &&
          parsed.state.length > 0
        ) {
          return <DesktopAuthBridge port={parsed.port} state={parsed.state} fromRedirect />;
        }
      }
    } catch {
      // Ignore malformed session storage
    }
  }

  if (sync.authLoading) {
    return (
      <div className="min-h-[100dvh] w-full bg-canvas flex flex-col items-center justify-center gap-3 p-6">
        <div className="w-10 h-10 rounded-xl bg-teal text-on-brand flex items-center justify-center animate-pulse">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <rect x="4" y="4" width="4.5" height="16" rx="1.5" fill="currentColor" />
            <rect x="10" y="4" width="4.5" height="10.5" rx="1.5" fill="currentColor" />
            <rect x="16" y="4" width="4.5" height="13.5" rx="1.5" fill="currentColor" />
            <circle cx="12.25" cy="18" r="1.75" fill="#FFD43B" />
          </svg>
        </div>
        <span className="text-xs font-medium text-ink-secondary">Loading Prism Kanban...</span>
      </div>
    );
  }

  if (sync.configured && !sync.user && !guestMode) {
    return (
      <AuthScreen
        sync={sync}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onContinueLocal={() => {
          try {
            window.localStorage.setItem("prism.auth.guest", "1");
          } catch {
            // ignore
          }
          setGuestMode(true);
        }}
        onAuthenticated={async () => {
          try {
            window.localStorage.removeItem("prism.auth.guest");
          } catch {
            // ignore
          }
          setGuestMode(false);
        }}
      />
    );
  }

  return (
    <>
      {isMobile ? (
        <MobileShell
          activeTab={mobileTab}
          onChangeTab={setMobileTab}
          theme={theme}
          themePref={prefs.theme}
          onToggleTheme={handleToggleTheme}
          onChangeThemePref={handleChangeThemePref}
          sync={sync}
          plans={lapangPlans}
          timetable={timetable}
          aiSettings={aiSettings}
          onAiSettingsChange={setAiSettings}
          tasks={allTasks}
          tree={tree}
          board={board}
          activeFolderId={activeFolderId}
          queuedBriefs={queuedBriefs}
          onSelectFolder={handleSelectFolder}
          onCreateFolder={async (parentId, name, kind) => {
            await api.createFolder({ parentId, name, kind });
            await reloadAll();
          }}
          onReshuffle={() => handleReshuffle()}
          onUpdateSessionStatus={handleUpdateSessionStatus}
          onApplyPlansSessions={handleApplyPlansSessions}
          onMoveSession={handleMoveSession}
          onMoveClass={handleMoveClass}
          onSaveTimetable={handleSaveTimetable}
          onStartFocus={(task, session) => setActiveFocus({ task, session })}
          onOpenImport={() => {
            setClipboardSnip(null);
            setSharedText(null);
            setSharedFile(null);
            setImportOpen(true);
          }}
          onOpenAiSettings={() => {
            setSettingsTab("ai");
            setSettingsOpen(true);
          }}
          onOpenAuth={() => {
            try {
              window.localStorage.removeItem("prism.auth.guest");
            } catch {
              // ignore
            }
            setGuestMode(false);
          }}
          onSelectTask={setSelectedTask}
          onMoveTask={handleMoveTask}
          onToggleDone={handleToggleDone}
          onCreateTask={async (folderId, columnId, title) => {
            await api.createTask({ folderId, columnId, title });
            await reloadAll();
          }}
          onProcessOfflineQueue={handleProcessOfflineQueue}
          onWorkspaceImported={reloadWorkspace}
          onToast={showToast}
        />
      ) : (
        <div
          className="h-screen w-screen flex flex-col overflow-hidden"
          style={{ backgroundColor: "var(--color-bg-canvas)" }}
        >
          <BreadcrumbBar
            mode={mode}
            syncStatus={sync.status}
            breadcrumbs={activeInfo?.path ?? []}
            activeFolder={activeInfo?.node ?? null}
            isRollup={isRollup}
            isFullscreen={isFullscreen}
            theme={theme}
            onChangeMode={(next) => {
              setMode(next);
              setSelectedTask(null);
            }}
            onOpenSync={() => {
              setSettingsTab("sync");
              setSettingsOpen(true);
            }}
            onToggleDrawer={() => setDrawerOpen((v) => !v)}
            onSelectFolder={(id) => {
              setMode("boards");
              handleSelectFolder(id);
            }}
            onToggleRollup={() => setIsRollup((v) => !v)}
            onOpenImport={() => {
              setClipboardSnip(null);
              setSharedText(null);
              setImportOpen(true);
            }}
            onToggleTheme={handleToggleTheme}
            onOpenSettings={() => {
              setSettingsTab("ai");
              setSettingsOpen(true);
            }}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onToggleFullscreen={async () => {
              const next = await toggleWindowFullscreen();
              setIsFullscreen(next);
            }}
          />

          {/* Desktop Main Content */}
          <div key={mode} className="flex-1 flex flex-col min-h-0 anim-view-enter">
          {mode === "schedule" ? (
            <ScheduleView
              plans={lapangPlans}
              timetable={timetable}
              tasks={allTasks}
              onReshuffle={() => handleReshuffle()}
              onUpdateSessionStatus={handleUpdateSessionStatus}
              onApplyPlansSessions={handleApplyPlansSessions}
              onMoveSession={handleMoveSession}
              onMoveClass={handleMoveClass}
              onStartFocus={(task, session) => setActiveFocus({ task, session })}
              onToast={showToast}
            />
          ) : mode === "timetable" ? (
            <TimetableView
              timetable={timetable}
              aiSettings={aiSettings}
              onAiSettingsChange={setAiSettings}
              onOpenAiSettings={() => {
                setSettingsTab("ai");
                setSettingsOpen(true);
              }}
              onSaveTimetable={handleSaveTimetable}
              onToast={showToast}
            />
          ) : board ? (
            <KanbanBoard
              board={board}
              onMoveTask={handleMoveTask}
              onCreateTask={async (folderId, columnId, title) => {
                await api.createTask({ folderId, columnId, title });
                await reloadAll();
              }}
              onToggleDone={handleToggleDone}
              onCyclePriority={handleCyclePriority}
              onRenameTask={async (task, newTitle) => {
                await api.updateTask({ id: task.id, title: newTitle });
                await reloadAll();
              }}
              onSelectTask={setSelectedTask}
              onStartFocus={(task) => setActiveFocus({ task })}
              onCreateColumn={async (folderId, name) => {
                await api.createColumn(folderId, name);
                await reloadAll();
              }}
              onDeleteColumn={async (colId) => {
                await api.deleteColumn(colId);
                await reloadAll();
              }}
            />
          ) : (
            <FolderGridView
              activeFolder={activeInfo?.node ?? null}
              items={activeInfo ? activeInfo.node.children : tree}
              deadlines={deadlines}
              onSelectFolder={(id) => handleSelectFolder(id)}
              onCreateFolder={async (parentId, name, kind: FolderKind) => {
                await api.createFolder({ parentId, name, kind });
                await reloadAll();
              }}
              onOpenRollup={activeInfo ? () => setIsRollup(true) : undefined}
            />
          )}
          </div>

          <FolderDrawer
            open={drawerOpen}
            tree={tree}
            activeFolderId={activeFolderId}
            onClose={() => setDrawerOpen(false)}
            onSelectFolder={(id) => {
              setMode("boards");
              handleSelectFolder(id);
            }}
            onCreateFolder={async (parentId, name, kind) => {
              await api.createFolder({ parentId, name, kind });
              await reloadAll();
            }}
            onDeleteFolder={async (id) => {
              await api.deleteFolder(id);
              if (activeFolderId === id) setActiveFolderId(null);
              await reloadAll();
            }}
          />
        </div>
      )}

      {/* Shared Overlays */}
      <TaskDetailDrawer
        task={selectedTask}
        columns={board?.columns ?? []}
        assignmentName={board?.folder.name ?? ""}
        onClose={() => setSelectedTask(null)}
        onSave={async (params) => {
          await api.updateTask(params);
          await reloadAll();
        }}
        onDelete={async (id) => {
          await api.deleteTask(id);
          await reloadAll();
        }}
        onStartFocus={(task) => setActiveFocus({ task })}
      />

      <ImportBriefModal
        open={importOpen}
        activeFolder={activeInfo?.node ?? null}
        aiSettings={aiSettings}
        onAiSettingsChange={setAiSettings}
        initialClipboardImage={clipboardSnip}
        initialSharedText={sharedText}
        initialSharedFile={sharedFile}
        onClose={() => {
          setImportOpen(false);
          setClipboardSnip(null);
          setSharedText(null);
          setSharedFile(null);
        }}
        onOpenSettings={() => {
          setSettingsTab("ai");
          setSettingsOpen(true);
        }}
        onQueuedOffline={async () => {
          setQueuedBriefs(await offlineBriefQueue.list());
          showToast("Brief queued offline. Will extract when online.");
        }}
        onCommitted={async (ids) => {
          await reloadWorkspace();
          await handleReshuffle();
          if (ids[0]) {
            setActiveFolderId(ids[0]);
            setIsRollup(false);
          }
          showToast(`Imported ${ids.length} assignment${ids.length === 1 ? "" : "s"}`);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        initialSettings={aiSettings}
        themePref={prefs.theme}
        onChangeThemePref={handleChangeThemePref}
        sync={sync}
        onWorkspaceImported={reloadWorkspace}
        onToast={showToast}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => setAiSettings(updated)}
      />

      {focusPresence.mounted && focusPresence.presentValue && (
        <FocusView
          task={focusPresence.presentValue.task}
          session={focusPresence.presentValue.session}
          courseLabel={focusCourseLabel}
          upNextTitle={upNextTitle}
          closing={focusPresence.closing}
          onComplete={handleCompleteFocus}
          onReschedule={handleRescheduleFocusSession}
          onClose={() => setActiveFocus(null)}
        />
      )}

      <ReminderScheduler plans={lapangPlans} timetable={timetable} />

      <CheckinSheet
        plans={lapangPlans}
        ready={workspaceReady}
        onMarkSessionDone={(id) => handleUpdateSessionStatus(id, "done")}
        onReshuffle={() => handleReshuffle()}
        onToast={showToast}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {toastPresence.mounted && toastPresence.presentValue && (
        <div
          className={`${toastPresence.closing ? "anim-toast-out pointer-events-none" : "anim-toast"} fixed bottom-20 md:bottom-4 left-4 right-4 md:left-auto md:right-4 z-50 px-3.5 py-2.5 rounded-xl bg-ink text-surface text-xs font-medium shadow-overlay flex items-center justify-between gap-3 max-w-sm md:ml-auto`}
        >
          <span className="truncate">{toastPresence.presentValue.message}</span>
          {toastPresence.presentValue.onUndo && (
            <button
              type="button"
              onClick={async () => {
                const fn = toastPresence.presentValue?.onUndo;
                setToast(null);
                if (fn) await fn();
              }}
              className="pressable px-2.5 py-1 rounded-lg bg-teal-soft text-teal-dark text-[11px] font-bold shrink-0 hover:brightness-95"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </>
  );
}

export default App;

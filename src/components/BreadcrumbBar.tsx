import {
  Calendar,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  HelpCircle,
  Kanban,
  Layers,
  Moon,
  PanelLeft,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";
import type { AppMode, FolderNode, SyncStatus, ThemeMode } from "../types";

interface BreadcrumbBarProps {
  mode: AppMode;
  syncStatus: SyncStatus;
  breadcrumbs: FolderNode[];
  activeFolder: FolderNode | null;
  isRollup: boolean;
  isFullscreen: boolean;
  theme: ThemeMode;
  onChangeMode: (mode: AppMode) => void;
  onOpenSync: () => void;
  onToggleDrawer: () => void;
  onSelectFolder: (folderId: string | null) => void;
  onToggleRollup: () => void;
  onOpenImport: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts?: () => void;
  onToggleFullscreen: () => void;
}

export function BreadcrumbBar({
  mode,
  syncStatus,
  breadcrumbs,
  activeFolder,
  isRollup,
  isFullscreen: _isFullscreen,
  theme,
  onChangeMode,
  onOpenSync,
  onToggleDrawer,
  onSelectFolder,
  onToggleRollup,
  onOpenImport,
  onToggleTheme,
  onOpenSettings,
  onOpenShortcuts,
  onToggleFullscreen: _onToggleFullscreen,
}: BreadcrumbBarProps) {
  const showRollupToggle =
    mode === "boards" &&
    activeFolder &&
    (activeFolder.kind === "course" || activeFolder.kind === "topic");

  const syncLabel =
    syncStatus === "synced"
      ? "Synced"
      : syncStatus === "syncing"
      ? "Syncing..."
      : syncStatus === "offline"
      ? "Offline"
      : syncStatus === "error"
      ? "Sync Error"
      : "Local";

  return (
    <header
      className="h-11 shrink-0 flex items-center justify-between px-3.5 border-b"
      style={{
        backgroundColor: "var(--color-bg-chrome)",
        borderColor: "var(--color-border-subtle)",
      }}
    >
      {/* Left: Folders trigger + Breadcrumbs */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleDrawer}
          className="pressable flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-medium transition-colors hover:brightness-110"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
            color: "var(--color-text-primary)",
          }}
          title="Toggle Folder Drawer (B)"
        >
          <PanelLeft className="w-3.5 h-3.5" style={{ color: "var(--color-text-secondary)" }} />
          <span>Folders</span>
          <kbd
            className="px-1.5 py-0.5 text-[10px] font-mono rounded border"
            style={{
              backgroundColor: "var(--color-bg-elevated)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-secondary)",
            }}
          >
            B
          </kbd>
        </button>

        <div className="w-px h-4" style={{ backgroundColor: "var(--color-border-default)" }} />

        {/* Mode Switcher: Boards | Schedule | Timetable */}
        <div
          className="flex items-center p-0.5 rounded-lg border shrink-0"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          {(
            [
              { id: "boards", label: "Boards", Icon: Kanban },
              { id: "schedule", label: "Schedule", Icon: Calendar },
              { id: "timetable", label: "Timetable", Icon: Clock },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeMode(id)}
                className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? "var(--color-accent-primary)" : "transparent",
                  color: active ? "var(--color-text-on-accent)" : "var(--color-text-secondary)",
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {mode === "boards" && (
          <>
            <div className="w-px h-4" style={{ backgroundColor: "var(--color-border-default)" }} />
            <nav className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className="text-xs whitespace-nowrap transition-colors"
                style={{
                  color: breadcrumbs.length === 0 ? "var(--color-text-primary)" : "var(--color-text-secondary)",
                  fontWeight: breadcrumbs.length === 0 ? 500 : 400,
                }}
              >
                All Courses
              </button>
              {breadcrumbs.map((node, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div key={node.id} className="flex items-center gap-1.5 min-w-0">
                    <ChevronRight
                      className="w-3 h-3 shrink-0"
                      style={{ color: "var(--color-text-muted)" }}
                    />
                    <button
                      type="button"
                      onClick={() => onSelectFolder(node.id)}
                      className="text-xs truncate max-w-[180px] transition-colors"
                      style={{
                        color: isLast ? "var(--color-text-primary)" : "var(--color-text-secondary)",
                        fontWeight: isLast ? 500 : 400,
                      }}
                    >
                      {node.name}
                    </button>
                  </div>
                );
              })}
            </nav>
          </>
        )}
      </div>

      {/* Right: Roll-Up, Sync pill, Import Brief, Theme, Settings, F11 */}
      <div className="flex items-center gap-2 shrink-0">
        {showRollupToggle && (
          <button
            type="button"
            onClick={onToggleRollup}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors"
            style={{
              backgroundColor: isRollup ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
              borderColor: isRollup ? "var(--color-border-accent)" : "var(--color-border-default)",
              color: isRollup ? "var(--color-accent-text)" : "var(--color-text-secondary)",
            }}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Roll-Up Board</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSync}
          className="pressable flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors hover:brightness-110"
          style={{
            backgroundColor:
              syncStatus === "synced" ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
            borderColor:
              syncStatus === "synced" ? "var(--color-border-accent)" : "var(--color-border-subtle)",
            color:
              syncStatus === "synced" ? "var(--color-accent-text)" : "var(--color-text-secondary)",
          }}
          title={
            syncStatus === "synced"
              ? "Real-time cloud sync active"
              : syncStatus === "syncing"
              ? "Syncing changes to cloud..."
              : syncStatus === "offline"
              ? "Offline · changes will auto-sync when online"
              : "Cloud Sync & Backup"
          }
        >
          {syncStatus === "offline" ? (
            <CloudOff className="w-3 h-3" />
          ) : (
            <Cloud className="w-3 h-3" />
          )}
          <span>{syncLabel}</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-opacity hover:opacity-90"
          style={{
            backgroundColor: "var(--color-accent-primary)",
            color: "var(--color-text-on-accent)",
          }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Import Brief</span>
          <kbd
            className="px-1.5 py-0.5 text-[10px] font-mono rounded"
            style={{ backgroundColor: "rgba(11, 13, 16, 0.2)" }}
          >
            Ctrl+V
          </kbd>
        </button>

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="pressable p-1.5 rounded-md border transition-colors hover:brightness-110"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-secondary)",
            }}
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          className="pressable p-1.5 rounded-md border transition-colors hover:brightness-110"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
            color: "var(--color-text-secondary)",
          }}
          title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="pressable p-1.5 rounded-md border transition-colors hover:brightness-110"
          style={{
            backgroundColor: "var(--color-bg-surface)",
            borderColor: "var(--color-border-subtle)",
            color: "var(--color-text-secondary)",
          }}
          title="AI Model & API Settings"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}

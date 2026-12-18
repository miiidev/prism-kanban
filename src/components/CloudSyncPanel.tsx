import { useState } from "react";
import {
  Cloud,
  CloudOff,
  Download,
  LogOut,
  RefreshCw,
  Shield,
  Upload,
} from "lucide-react";
import { api } from "../api/client";
import { parseLapangBackupJson } from "../lib/lapang/bridge";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import type { WorkspaceSnapshot } from "../types";

interface CloudSyncPanelProps {
  sync: CloudSyncState;
  onWorkspaceImported: () => Promise<void>;
  onToast: (msg: string) => void;
  hideAuthCard?: boolean;
}

export function CloudSyncPanel({ sync, onWorkspaceImported, onToast, hideAuthCard = false }: CloudSyncPanelProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (isSignUp) {
        await sync.signUpEmail(email, password);
        onToast("Account created & auto-sync active");
      } else {
        await sync.signInEmail(email, password);
        onToast("Signed in · real-time sync active");
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleExportWorkspace = async () => {
    const snap = await api.exportWorkspaceJson();
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prism-kanban-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("Exported workspace JSON backup (API keys excluded)");
  };

  const handleImportWorkspace = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceSnapshot;
      if (!Array.isArray(parsed.folders) || !Array.isArray(parsed.tasks)) {
        throw new Error("Invalid Prism Kanban backup JSON");
      }
      await api.importWorkspaceJson(parsed);
      await onWorkspaceImported();
      onToast(`Imported ${parsed.folders.length} folders & ${parsed.tasks.length} tasks`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportLapangBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { drafts, timetable } = parseLapangBackupJson(text);
      if (timetable) {
        await api.saveTimetable(JSON.stringify(timetable));
      }
      if (drafts.length > 0) {
        await api.commitExtractedBrief(drafts);
      }
      await onWorkspaceImported();
      onToast(`Imported ${drafts.length} Lapang plan(s)${timetable ? " + timetable" : ""}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      {!hideAuthCard && (
        <>
          {/* Firebase Cloud Sync */}
          <div
            className="p-4 rounded-xl border space-y-3"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-subtle)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {sync.status === "offline" ? (
                  <CloudOff className="w-4 h-4" style={{ color: "var(--color-text-muted)" }} />
                ) : (
                  <Cloud className="w-4 h-4" style={{ color: "var(--color-accent-text)" }} />
                )}
                <div>
                  <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
                    Firebase Cross-Device Sync
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                    {sync.configured
                      ? sync.user
                        ? `Signed in as ${sync.user.email ?? sync.user.uid}`
                        : "Configured · Sign in to sync across PC & phone"
                      : "Local-first mode (add VITE_FIREBASE_* env vars to enable cloud sync)"}
                  </div>
                </div>
              </div>

          <span
            className="px-2 py-0.5 rounded-full text-[11px] font-medium"
            style={{
              backgroundColor:
                sync.status === "synced" ? "var(--color-accent-subtle)" : "var(--color-bg-surface)",
              color:
                sync.status === "synced" ? "var(--color-accent-text)" : "var(--color-text-secondary)",
            }}
          >
            {sync.status}
          </span>
        </div>

        {sync.configured && !sync.user && (
          <form onSubmit={handleEmailAuth} className="space-y-2.5 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="px-3 py-2 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-default)",
                  color: "var(--color-text-primary)",
                }}
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="px-3 py-2 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-default)",
                  color: "var(--color-text-primary)",
                }}
              />
            </div>

            {authError && (
              <div className="text-xs" style={{ color: "var(--color-status-high-text)" }}>
                {authError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={authBusy}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor: "var(--color-accent-primary)",
                  color: "var(--color-text-on-accent)",
                }}
              >
                {authBusy ? "Please wait..." : isSignUp ? "Create Account" : "Sign In"}
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  setAuthBusy(true);
                  setAuthError(null);
                  try {
                    await sync.signInGoogle();
                    onToast("Signed in with Google · real-time sync active");
                  } catch (e) {
                    setAuthError(e instanceof Error ? e.message : String(e));
                  } finally {
                    setAuthBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-60"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-default)",
                  color: "var(--color-text-primary)",
                }}
              >
                Continue with Google
              </button>

              <button
                type="button"
                onClick={() => setIsSignUp((v) => !v)}
                className="text-xs hover:underline ml-auto"
                style={{ color: "var(--color-accent-text)" }}
              >
                {isSignUp ? "Already have an account?" : "Need an account?"}
              </button>
            </div>
          </form>
        )}

        {sync.configured && sync.user && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div
              className="text-[11px]"
              style={{
                color:
                  sync.status === "error"
                    ? "var(--color-status-high-text)"
                    : "var(--color-text-muted)",
              }}
            >
              {sync.status === "syncing"
                ? "Syncing changes..."
                : sync.status === "offline"
                ? "Offline · will auto-sync when online"
                : sync.status === "error"
                ? sync.error ?? "Sync error"
                : sync.lastSyncedAt
                ? `Live auto-sync · synced ${new Date(sync.lastSyncedAt).toLocaleTimeString()}`
                : "Live auto-sync active"}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sync.syncNow()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  sync.status === "error" ? "" : "border"
                }`}
                style={
                  sync.status === "error"
                    ? {
                        backgroundColor: "var(--color-accent-primary)",
                        color: "var(--color-text-on-accent)",
                      }
                    : {
                        backgroundColor: "var(--color-bg-surface)",
                        borderColor: "var(--color-border-subtle)",
                        color: "var(--color-text-secondary)",
                      }
                }
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sync.status === "syncing" ? "animate-spin" : ""}`} />
                <span>{sync.status === "error" ? "Retry sync" : "Refresh"}</span>
              </button>
              <button
                type="button"
                onClick={() => sync.signOutUser()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-secondary)",
                }}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        )}
      </div>

          {/* Device-only BYOK guarantee */}
          <div
            className="p-3 rounded-lg border flex items-start gap-2.5 text-xs"
            style={{
              backgroundColor: "var(--color-accent-subtle)",
              borderColor: "var(--color-border-accent)",
              color: "var(--color-accent-text)",
            }}
          >
            <Shield className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Device-only API Keys:</strong> Your Gemini/OpenAI/Anthropic keys stay strictly on this device and are never uploaded to Firestore or included in JSON backups.
            </span>
          </div>
        </>
      )}

      {/* JSON Backup & Lapang Import */}
      <div
        className="p-4 rounded-xl border space-y-3"
        style={{
          backgroundColor: "var(--color-bg-chrome)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        <div className="text-xs font-semibold" style={{ color: "var(--color-text-primary)" }}>
          JSON Backup & Lapang Migration
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportWorkspace}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Workspace (.json)</span>
          </button>

          <label
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Workspace (.json)</span>
            <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportWorkspace} />
          </label>

          <label
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: "var(--color-bg-surface)",
              borderColor: "var(--color-border-accent)",
              color: "var(--color-accent-text)",
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Lapang Backup (.json)</span>
            <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportLapangBackup} />
          </label>
        </div>
      </div>
    </div>
  );
}

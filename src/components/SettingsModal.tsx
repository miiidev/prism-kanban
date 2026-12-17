import { useEffect, useState } from "react";
import { Cloud, Eye, EyeOff, Key, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { api } from "../api/tauri";
import { LEAD_MINUTE_OPTIONS, type ThemePref, updatePrefs, usePrefs } from "../lib/prefs";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import type { AiProvider, AiSettingsView, ConnectionTestResult } from "../types";
import { CloudSyncPanel } from "./CloudSyncPanel";
import { FocusToggles } from "./lapang/FocusToggles";
import { SlidingSegmented } from "./lapang/SlidingSegmented";

interface SettingsModalProps {
  open: boolean;
  initialTab?: "ai" | "sync" | "prefs";
  initialSettings: AiSettingsView | null;
  themePref: ThemePref;
  onChangeThemePref: (next: ThemePref) => void;
  sync: CloudSyncState;
  onWorkspaceImported: () => Promise<void>;
  onToast: (msg: string) => void;
  onClose: () => void;
  onSaved: (settings: AiSettingsView) => void;
}

const PROVIDERS: {
  id: AiProvider;
  label: string;
  caps: string;
  defaultModel: string;
  defaultBaseUrl: string;
  presets: string[];
  keyHint: string;
}[] = [
  {
    id: "gemini",
    label: "Google Gemini",
    caps: "Audio · PDF · Vision",
    defaultModel: "gemini-2.5-flash",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    presets: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    keyHint: "No developer API key is bundled. Get your own key at aistudio.google.com.",
  },
  {
    id: "openai",
    label: "OpenAI",
    caps: "Vision · Text",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    presets: ["gpt-4o-mini", "gpt-4o", "o4-mini"],
    keyHint: "No developer API key is bundled. Get your key at platform.openai.com.",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    caps: "PDF · Vision",
    defaultModel: "claude-sonnet-4-20250514",
    defaultBaseUrl: "https://api.anthropic.com",
    presets: ["claude-sonnet-4-20250514", "claude-3-5-haiku-20241022"],
    keyHint: "No developer API key is bundled. Get your key at console.anthropic.com.",
  },
  {
    id: "custom",
    label: "Custom / Ollama",
    caps: "Local / OpenAI API",
    defaultModel: "llama3.2",
    defaultBaseUrl: "http://localhost:11434/v1",
    presets: ["llama3.2", "qwen2.5:14b", "mistral"],
    keyHint: "Optional for local Ollama/LM Studio; required for OpenRouter or hosted endpoints.",
  },
];

export function SettingsModal({
  open,
  initialTab = "ai",
  initialSettings,
  themePref,
  onChangeThemePref,
  sync,
  onWorkspaceImported,
  onToast,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"ai" | "sync" | "prefs">(initialTab);
  const [reminderHint, setReminderHint] = useState<string | null>(null);
  const prefs = usePrefs();
  const [provider, setProvider] = useState<AiProvider>("gemini");
  const [modelId, setModelId] = useState("gemini-2.5-flash");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [savedKeyHint, setSavedKeyHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (open && initialSettings) {
      setProvider(initialSettings.provider);
      setModelId(initialSettings.model_id);
      setBaseUrl(initialSettings.base_url ?? "");
      setHasSavedKey(initialSettings.has_api_key);
      setSavedKeyHint(initialSettings.key_hint);
      setApiKeyInput("");
      setTestResult(null);
      setError(null);
    }
  }, [open, initialSettings]);

  if (!open) return null;

  const activeMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const handleSelectProvider = (next: AiProvider) => {
    setProvider(next);
    const meta = PROVIDERS.find((p) => p.id === next)!;
    setModelId(meta.defaultModel);
    setBaseUrl("");
    setApiKeyInput("");
    setTestResult(null);
    setError(null);
  };

  const handleSave = async (): Promise<AiSettingsView | null> => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.saveAiSettings({
        provider,
        model_id: modelId.trim() || activeMeta.defaultModel,
        base_url: baseUrl.trim() || null,
        api_key: apiKeyInput.trim() || null,
      });
      setHasSavedKey(updated.has_api_key);
      setSavedKeyHint(updated.key_hint);
      setApiKeyInput("");
      onSaved(updated);
      return updated;
    } catch (e) {
      setError(String(e));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    const saved = await handleSave();
    if (!saved) return;
    setTesting(true);
    try {
      const res = await api.testAiConnection();
      setTestResult(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveKey = async () => {
    try {
      const updated = await api.deleteApiKey(provider);
      setHasSavedKey(updated.has_api_key);
      setSavedKeyHint(updated.key_hint);
      setApiKeyInput("");
      setTestResult(null);
      onSaved(updated);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleToggleReminders = async () => {
    setReminderHint(null);
    const nextEnabled = !prefs.reminders.enabled;
    if (!nextEnabled) {
      updatePrefs({ reminders: { enabled: false } });
      return;
    }
    if (typeof Notification === "undefined") {
      setReminderHint("Notifications are not supported in this environment.");
      return;
    }
    if (Notification.permission === "denied") {
      setReminderHint("Notifications are blocked in site/app permissions.");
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(5, 7, 10, 0.65)" }}>
      <div
        className="w-full max-w-[680px] max-h-[90vh] overflow-y-auto rounded-xl border shadow-modal p-6 space-y-4"
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-default)",
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              {activeTab === "ai"
                ? "AI Model & API Settings"
                : activeTab === "sync"
                  ? "Cloud Sync & Backup"
                  : "Preferences & Reminders"}
            </h2>
            <p className="text-xs mt-1" style={{ color: "var(--color-text-secondary)" }}>
              {activeTab === "ai"
                ? "Bring your own API key and model. Keys stay strictly on this device."
                : activeTab === "sync"
                  ? "Sync boards, timetable, and sessions across PC and phone via Firebase."
                  : "Customize appearance, local study alerts, and focus defaults on this PC."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:brightness-125"
            style={{ color: "var(--color-text-muted)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Settings Tabs */}
        <div
          className="flex items-center p-1 rounded-lg border gap-1"
          style={{
            backgroundColor: "var(--color-bg-chrome)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          {(
            [
              { id: "ai", label: "AI Model (BYOK)", Icon: Key },
              { id: "sync", label: "Cloud Sync & Backup", Icon: Cloud },
              { id: "prefs", label: "Preferences", Icon: SlidersHorizontal },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? "var(--color-bg-surface)" : "transparent",
                  color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === "sync" ? (
          <CloudSyncPanel
            sync={sync}
            onWorkspaceImported={onWorkspaceImported}
            onToast={onToast}
          />
        ) : activeTab === "prefs" ? (
          <div className="space-y-3.5">
            {/* Appearance */}
            <div
              className="p-3.5 rounded-xl border space-y-2.5"
              style={{
                backgroundColor: "var(--color-bg-chrome)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="text-[13px] font-semibold text-ink">Appearance</div>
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
            <div
              className="p-3.5 rounded-xl border space-y-3"
              style={{
                backgroundColor: "var(--color-bg-chrome)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">Study reminders</div>
                  <div className="text-[11px] text-ink-subtle">
                    Alert before sessions while Prism Kanban is open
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

              <div className="border-t border-line pt-2.5 flex items-center justify-between gap-3">
                <span className="text-[12px] font-semibold text-ink">Lead time</span>
                <div className="flex items-center gap-1.5">
                  {LEAD_MINUTE_OPTIONS.map((m) => {
                    const active = prefs.reminders.leadMinutes === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updatePrefs({ reminders: { leadMinutes: m } })}
                        className={`pressable min-h-[28px] px-2.5 rounded-lg text-[11px] font-bold transition-colors ${
                          active
                            ? "bg-teal text-on-brand"
                            : "bg-surface border border-line text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {m}m
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-line pt-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">Free-gap nudges</div>
                  <div className="text-[11px] text-ink-subtle">
                    Alert when a 30m+ gap opens in your schedule
                  </div>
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

              <div className="border-t border-line pt-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-ink">Morning summary</div>
                  <div className="text-[11px] text-ink-subtle">Daily 8:00 AM study block count</div>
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

              <div className="border-t border-line pt-2.5 flex items-center justify-between gap-2">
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
                    className="px-2 py-1 rounded-lg border border-line bg-surface text-ink outline-none"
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
                    className="px-2 py-1 rounded-lg border border-line bg-surface text-ink outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Focus Timer Defaults */}
            <div
              className="p-3.5 rounded-xl border space-y-2.5"
              style={{
                backgroundColor: "var(--color-bg-chrome)",
                borderColor: "var(--color-border-subtle)",
              }}
            >
              <div className="text-[13px] font-semibold text-ink">Focus timer defaults</div>
              <FocusToggles />
            </div>

            {/* Footer */}
            <div className="pt-1 flex items-center justify-between gap-3">
              <span className="text-[11px] text-ink-subtle">
                Preferences are stored locally on this PC.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="pressable px-4 py-2 rounded-lg bg-teal text-on-brand text-xs font-bold hover:bg-teal-hover"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>

        {/* Provider Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
            Provider
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {PROVIDERS.map((p) => {
              const active = p.id === provider;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectProvider(p.id)}
                  className="text-left p-2.5 rounded-lg border transition-colors"
                  style={{
                    backgroundColor: active ? "var(--color-accent-subtle)" : "var(--color-bg-chrome)",
                    borderColor: active ? "var(--color-border-accent)" : "var(--color-border-subtle)",
                  }}
                >
                  <div
                    className="text-[13px] font-medium"
                    style={{ color: active ? "var(--color-accent-text)" : "var(--color-text-primary)" }}
                  >
                    {p.label}
                  </div>
                  <div
                    className="text-[11px] mt-0.5"
                    style={{ color: active ? "var(--color-accent-text)" : "var(--color-text-muted)" }}
                  >
                    {p.caps}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Model ID */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
              Model ID
            </label>
            <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
              Any model ID supported by {activeMeta.label}
            </span>
          </div>
          <input
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            placeholder={activeMeta.defaultModel}
            className="w-full px-3 py-2 rounded-md border text-xs font-mono outline-none"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          />
          <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
            <span className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
              Presets:
            </span>
            {activeMeta.presets.map((preset) => {
              const active = modelId === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setModelId(preset)}
                  className="px-2 py-0.5 rounded-full border text-[11px] font-mono"
                  style={{
                    backgroundColor: active ? "var(--color-accent-subtle)" : "var(--color-bg-chrome)",
                    borderColor: active ? "var(--color-border-accent)" : "var(--color-border-subtle)",
                    color: active ? "var(--color-accent-text)" : "var(--color-text-secondary)",
                  }}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* API Key (BYOK) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
              API Key (BYOK)
            </label>
            <span
              className="inline-flex items-center gap-1 text-[11px]"
              style={{ color: "var(--color-status-low-text)" }}
            >
              <ShieldCheck className="w-3 h-3" />
              Stored in Windows Credential Manager
            </span>
          </div>

          <div
            className="flex items-center gap-2 px-3 py-2 rounded-md border"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-default)",
            }}
          >
            <Key className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--color-text-muted)" }} />
            <input
              type={showKey ? "text" : "password"}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                hasSavedKey && savedKeyHint
                  ? savedKeyHint
                  : provider === "custom"
                  ? "Optional API key..."
                  : "Paste your API key..."
              }
              className="flex-1 text-xs font-mono bg-transparent outline-none"
              style={{ color: "var(--color-text-primary)" }}
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="p-0.5"
              style={{ color: "var(--color-text-muted)" }}
            >
              {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
            {hasSavedKey && (
              <button
                type="button"
                onClick={handleRemoveKey}
                className="text-[11px] font-medium hover:underline"
                style={{ color: "var(--color-status-high-text)" }}
              >
                Remove
              </button>
            )}
          </div>
          <p className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
            {activeMeta.keyHint}
          </p>
        </div>

        {/* Custom Base URL */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium" style={{ color: "var(--color-text-secondary)" }}>
            Custom Base URL (optional — for Ollama, OpenRouter, or proxies)
          </label>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={activeMeta.defaultBaseUrl}
            className="w-full px-3 py-2 rounded-md border text-xs font-mono outline-none"
            style={{
              backgroundColor: "var(--color-bg-chrome)",
              borderColor: "var(--color-border-subtle)",
              color: "var(--color-text-primary)",
            }}
          />
        </div>

        {/* Connection Test Panel */}
        <div
          className="p-3 rounded-lg border flex items-center justify-between gap-3"
          style={{
            backgroundColor: "var(--color-bg-chrome)",
            borderColor: "var(--color-border-subtle)",
          }}
        >
          <div className="space-y-1.5 min-w-0">
            {testResult ? (
              <div className="flex items-center gap-1.5 text-[11px] font-mono">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: testResult.ok
                      ? "var(--color-status-low-dot)"
                      : "var(--color-status-high-dot)",
                  }}
                />
                <span
                  className="truncate"
                  style={{
                    color: testResult.ok
                      ? "var(--color-status-low-text)"
                      : "var(--color-status-high-text)",
                  }}
                >
                  {testResult.message}
                </span>
              </div>
            ) : (
              <div className="text-[11px] font-mono" style={{ color: "var(--color-text-muted)" }}>
                {hasSavedKey || provider === "custom"
                  ? "Ready to verify credentials & latency"
                  : "Add your API key above to enable AI extraction"}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span
                className="px-2 py-0.5 rounded-full border text-[10px]"
                style={{
                  backgroundColor: "var(--color-bg-surface)",
                  borderColor: "var(--color-border-subtle)",
                  color: "var(--color-text-secondary)",
                }}
              >
                Vision ✓
              </span>
              {(provider === "gemini" || provider === "anthropic") && (
                <span
                  className="px-2 py-0.5 rounded-full border text-[10px]"
                  style={{
                    backgroundColor: "var(--color-bg-surface)",
                    borderColor: "var(--color-border-subtle)",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  PDF ✓
                </span>
              )}
              {provider === "gemini" && (
                <span
                  className="px-2 py-0.5 rounded-full text-[10px]"
                  style={{
                    backgroundColor: "var(--color-status-audio-bg)",
                    color: "var(--color-status-audio-text)",
                  }}
                >
                  Native Audio ✓
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={testing || saving}
            onClick={handleTest}
            className="px-3 py-1.5 rounded-md border text-xs font-medium shrink-0 transition-colors hover:brightness-110 disabled:opacity-50"
            style={{
              backgroundColor: "var(--color-bg-elevated)",
              borderColor: "var(--color-border-default)",
              color: "var(--color-text-primary)",
            }}
          >
            {testing ? "Testing..." : "Test Connection"}
          </button>
        </div>

        {error && (
          <p className="text-xs" style={{ color: "var(--color-status-high-text)" }}>
            {error}
          </p>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-1">
          <span
            className="inline-flex items-center gap-1.5 text-[11px]"
            style={{ color: "var(--color-text-muted)" }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Requests go directly from your PC to your provider
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium"
              style={{ color: "var(--color-text-secondary)" }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const res = await handleSave();
                if (res) onClose();
              }}
              className="px-3.5 py-1.5 rounded-md text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{
                backgroundColor: "var(--color-accent-primary)",
                color: "var(--color-text-on-accent)",
              }}
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}

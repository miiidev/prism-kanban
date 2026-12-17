import { useEffect, useState } from "react";
import { Cloud, Eye, EyeOff, Key, ShieldCheck, X } from "lucide-react";
import { api } from "../api/tauri";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import type { AiProvider, AiSettingsView, ConnectionTestResult } from "../types";
import { CloudSyncPanel } from "./CloudSyncPanel";

interface SettingsModalProps {
  open: boolean;
  initialTab?: "ai" | "sync";
  initialSettings: AiSettingsView | null;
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
  sync,
  onWorkspaceImported,
  onToast,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"ai" | "sync">(initialTab);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(5, 7, 10, 0.65)" }}>
      <div
        className="w-full max-w-[680px] rounded-xl border shadow-modal p-6 space-y-4"
        style={{
          backgroundColor: "var(--color-bg-surface)",
          borderColor: "var(--color-border-default)",
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              {activeTab === "ai" ? "AI Model & API Settings" : "Cloud Sync & Backup"}
            </h2>
            <p className="text-xs mt-1" style={{ color: "var(--color-text-secondary)" }}>
              {activeTab === "ai"
                ? "Bring your own API key and model. Keys stay strictly on this device."
                : "Sync boards, timetable, and sessions across PC and phone via Firebase."}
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

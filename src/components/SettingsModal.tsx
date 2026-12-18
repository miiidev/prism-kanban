import { useEffect, useState } from "react";
import { ArrowLeft, Check, Cloud, Eye, EyeOff, Key, Plus, ShieldCheck, SlidersHorizontal, Trash2, X } from "lucide-react";
import { api } from "../api/tauri";
import { LEAD_MINUTE_OPTIONS, type ThemePref, updatePrefs, usePrefs } from "../lib/prefs";
import type { CloudSyncState } from "../lib/sync/syncEngine";
import { useModalPresence } from "../lib/useAnimatedPresence";
import type { AiKeyProfile, AiProvider, AiSettingsView, ConnectionTestResult } from "../types";
import { CloudSyncPanel } from "./CloudSyncPanel";
import { FocusToggles } from "./lapang/FocusToggles";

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
    label: "Custom / OpenRouter",
    caps: "Local / OpenAI API",
    defaultModel: "google/gemini-2.0-flash-exp:free",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    presets: ["google/gemini-2.0-flash-exp:free", "llama3.2", "qwen2.5:14b"],
    keyHint: "Works with OpenRouter, Ollama, LM Studio, or any OpenAI-compatible endpoint.",
  },
];

export function SettingsModal({
  open,
  initialTab = "ai",
  initialSettings,
  themePref: _themePref,
  onChangeThemePref: _onChangeThemePref,
  sync,
  onWorkspaceImported,
  onToast,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"ai" | "sync" | "prefs">(initialTab);
  const [aiView, setAiView] = useState<"list" | "edit">("list");
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);
  const [reminderHint, setReminderHint] = useState<string | null>(null);
  const prefs = usePrefs();
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileLabel, setProfileLabel] = useState("");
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
    if (open) {
      setActiveTab(initialTab);
      setAiView("list");
      setConfirmDeleteProfileId(null);
    }
  }, [open, initialTab]);

  const loadProfileIntoForm = (p: AiKeyProfile | null, fallback?: AiSettingsView | null) => {
    if (p) {
      setEditingProfileId(p.id);
      setProfileLabel(p.label);
      setProvider(p.provider);
      setModelId(p.model_id);
      setBaseUrl(p.base_url ?? "");
      setHasSavedKey(p.has_api_key);
      setSavedKeyHint(p.key_hint);
    } else if (fallback) {
      setEditingProfileId(fallback.active_profile_id);
      setProfileLabel("");
      setProvider(fallback.provider);
      setModelId(fallback.model_id);
      setBaseUrl(fallback.base_url ?? "");
      setHasSavedKey(fallback.has_api_key);
      setSavedKeyHint(fallback.key_hint);
    }
    setApiKeyInput("");
    setTestResult(null);
    setError(null);
  };

  const { mounted, closing } = useModalPresence(open, 165);

  useEffect(() => {
    if (open && initialSettings) {
      const activeProf =
        initialSettings.profiles.find((p) => p.id === initialSettings.active_profile_id) ??
        initialSettings.profiles[0] ??
        null;
      loadProfileIntoForm(activeProf, initialSettings);
    }
  }, [open, initialSettings]);

  if (!mounted) return null;

  const activeMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const profiles = initialSettings?.profiles ?? [];

  const handleStartNewProfile = () => {
    setEditingProfileId(null);
    setProfileLabel("");
    setProvider("custom");
    setModelId("google/gemini-2.0-flash-exp:free");
    setBaseUrl("https://openrouter.ai/api/v1");
    setApiKeyInput("");
    setHasSavedKey(false);
    setSavedKeyHint(null);
    setTestResult(null);
    setError(null);
    setAiView("edit");
  };

  const handleSelectProvider = (next: AiProvider) => {
    setProvider(next);
    const meta = PROVIDERS.find((p) => p.id === next)!;
    setModelId(meta.defaultModel);
    setBaseUrl(next === "custom" ? meta.defaultBaseUrl : "");
    setApiKeyInput("");
    setTestResult(null);
    setError(null);
  };

  const handleSave = async (): Promise<AiSettingsView | null> => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.saveAiSettings({
        profile_id: editingProfileId,
        label: profileLabel.trim() || activeMeta.label,
        provider,
        model_id: modelId.trim() || activeMeta.defaultModel,
        base_url: baseUrl.trim() || null,
        api_key: apiKeyInput.trim() || null,
        make_active: true,
      });
      setEditingProfileId(updated.active_profile_id);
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

  const handleUseProfile = async (profileId: string) => {
    setError(null);
    try {
      const updated = await api.setActiveAiProfile(profileId);
      onSaved(updated);
      const chosen = updated.profiles.find((p) => p.id === profileId) ?? null;
      loadProfileIntoForm(chosen, updated);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    setError(null);
    try {
      const updated = await api.deleteAiProfile(profileId);
      onSaved(updated);
      if (editingProfileId === profileId) {
        const nextProf =
          updated.profiles.find((p) => p.id === updated.active_profile_id) ??
          updated.profiles[0] ??
          null;
        loadProfileIntoForm(nextProf, updated);
      }
    } catch (e) {
      setError(String(e));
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
    <div className={`${closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-center justify-center p-4`} style={{ backgroundColor: "rgba(5, 7, 10, 0.65)" }}>
      <div
        className={`${closing ? "anim-modal-spring-out" : "anim-modal-spring"} w-full max-w-[680px] max-h-[90vh] overflow-y-auto rounded-xl border shadow-modal p-6 space-y-4`}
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

        <div key={activeTab} className="anim-view-enter">
        {activeTab === "sync" ? (
          <CloudSyncPanel
            sync={sync}
            onWorkspaceImported={onWorkspaceImported}
            onToast={onToast}
          />
        ) : activeTab === "prefs" ? (
          <div className="space-y-3.5">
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
        ) : aiView === "list" ? (
          <div className="space-y-4">
            {/* Saved API Key Profiles List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink">
                  Saved API Keys ({profiles.length})
                </span>
                <button
                  type="button"
                  onClick={handleStartNewProfile}
                  className="pressable inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal text-on-brand text-[11px] font-bold hover:bg-teal-hover"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Key</span>
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {profiles.map((p) => {
                  const isActive = p.id === initialSettings?.active_profile_id;
                  const provLabel = PROVIDERS.find((x) => x.id === p.provider)?.label ?? p.provider;
                  const showProviderBadge =
                    p.label.trim().toLowerCase() !== provLabel.trim().toLowerCase();
                  return (
                    <div
                      key={p.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        isActive
                          ? "border-teal bg-teal-soft"
                          : "border-line bg-muted/50"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-bold text-ink truncate">
                            {p.label}
                          </span>
                          {showProviderBadge && (
                            <span className="px-2 py-0.5 rounded-full border border-line bg-surface text-[10px] font-semibold text-ink-secondary">
                              {provLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-ink-secondary truncate mt-0.5">
                          {p.model_id} · {p.key_hint ?? "No key saved"}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal text-on-brand text-[11px] font-bold">
                            <Check className="w-3 h-3" />
                            <span>Active</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleUseProfile(p.id)}
                            className="pressable px-2.5 py-1 rounded-lg border border-line bg-surface text-[11px] font-bold text-ink hover:bg-muted"
                          >
                            Use
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            loadProfileIntoForm(p, initialSettings);
                            setAiView("edit");
                          }}
                          className="pressable px-2.5 py-1 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink-secondary hover:text-ink"
                        >
                          Edit
                        </button>
                        {profiles.length > 1 && (
                          confirmDeleteProfileId === p.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProfileId(null)}
                                className="px-2 py-1 rounded-lg border border-line bg-surface text-[11px] font-medium text-ink-secondary"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteProfileId(null);
                                  void handleDeleteProfile(p.id);
                                }}
                                className="px-2 py-1 rounded-lg bg-danger text-white text-[11px] font-bold"
                              >
                                Delete
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProfileId(p.id)}
                              aria-label={`Delete ${p.label}`}
                              className="pressable p-1.5 rounded-lg border border-line bg-surface text-danger-ink hover:bg-danger-bg"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="pt-1 flex items-center justify-between gap-3">
              <span className="text-[11px] text-ink-subtle">
                Keys stay strictly on this device and never sync to cloud.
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
          <div className="space-y-4">
            {/* Focused Edit / Add Key Profile View */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAiView("list")}
                className="pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-canvas text-xs font-semibold text-teal-dark hover:bg-muted"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Saved Keys</span>
              </button>
              <span className="text-xs font-bold text-ink truncate">
                {editingProfileId ? `Edit ${profileLabel || activeMeta.label}` : "Add New API Key"}
              </span>
            </div>

            <div className="p-4 rounded-xl border border-line bg-muted/40 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-ink-secondary">
                    Profile Name
                  </label>
                  <input
                    value={profileLabel}
                    onChange={(e) => setProfileLabel(e.target.value)}
                    placeholder={activeMeta.label}
                    className="w-full px-3 py-1.5 rounded-lg border border-line-strong bg-surface text-xs text-ink outline-none focus:border-teal"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-ink-secondary">
                    Provider
                  </label>
                  <div className="grid grid-cols-4 gap-1">
                    {PROVIDERS.map((p) => {
                      const active = p.id === provider;
                      const short = p.id === "anthropic" ? "Claude" : p.id === "gemini" ? "Gemini" : p.id === "openai" ? "OpenAI" : "Custom";
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectProvider(p.id)}
                          className={`py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                            active
                              ? "border-teal bg-teal text-on-brand"
                              : "border-line bg-surface text-ink-secondary hover:text-ink"
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-ink-secondary">
                  Model ID
                </label>
                <input
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  placeholder={activeMeta.defaultModel}
                  className="w-full px-3 py-1.5 rounded-lg border border-line-strong bg-surface text-xs font-mono text-ink outline-none focus:border-teal"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-ink-secondary">
                  Base URL (optional)
                </label>
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={activeMeta.defaultBaseUrl}
                  className="w-full px-3 py-1.5 rounded-lg border border-line-strong bg-surface text-xs font-mono text-ink outline-none focus:border-teal"
                />
              </div>

              <div className="flex items-center flex-wrap gap-1.5">
                <span className="text-[11px] text-ink-subtle">Presets:</span>
                {activeMeta.presets.map((preset) => {
                  const active = modelId === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setModelId(preset)}
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-mono ${
                        active
                          ? "border-teal bg-teal-soft text-teal-dark font-bold"
                          : "border-line bg-surface text-ink-secondary"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-ink-secondary">
                    API Key (BYOK)
                  </label>
                  <span className="inline-flex items-center gap-1 text-[10px] text-teal-dark font-medium">
                    <ShieldCheck className="w-3 h-3" />
                    Device-only
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-line-strong bg-surface">
                    <Key className="w-3.5 h-3.5 shrink-0 text-ink-subtle" />
                    <input
                      type={showKey ? "text" : "password"}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={
                        hasSavedKey && savedKeyHint
                          ? savedKeyHint
                          : provider === "custom"
                            ? "Paste OpenRouter / API key..."
                            : "Paste your API key..."
                      }
                      className="flex-1 text-xs font-mono bg-transparent text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="p-0.5 text-ink-subtle hover:text-ink"
                    >
                      {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {hasSavedKey && (
                      <button
                        type="button"
                        onClick={handleRemoveKey}
                        className="text-[10px] font-semibold text-danger-ink hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={testing || saving}
                    onClick={handleTest}
                    className="pressable px-3 py-1.5 rounded-lg border border-line bg-surface text-xs font-semibold text-ink hover:bg-muted disabled:opacity-50"
                  >
                    {testing ? "Testing..." : "Test"}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="pressable px-3 py-1.5 rounded-lg bg-teal text-on-brand text-xs font-bold hover:bg-teal-hover disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Save"}
                  </button>
                </div>
                <p className="text-[10px] text-ink-subtle">{activeMeta.keyHint}</p>
              </div>

              {testResult && (
                testResult.ok ? (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: "var(--color-status-low-dot)" }}
                    />
                    <span style={{ color: "var(--color-status-low-text)" }}>
                      {testResult.message}
                    </span>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl border border-danger-border bg-danger-bg space-y-2">
                    <div className="text-xs font-bold text-danger-ink">
                      Connection test failed
                    </div>
                    <p className="text-[11px] text-ink leading-relaxed">
                      {testResult.message}
                    </p>
                    <button
                      type="button"
                      disabled={testing || saving}
                      onClick={() => void handleTest()}
                      className="pressable px-2.5 py-1 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink hover:bg-muted disabled:opacity-50"
                    >
                      {testing ? "Testing..." : "Retry Test"}
                    </button>
                  </div>
                )
              )}

              {error && (
                <div className="text-xs font-medium text-danger-ink">{error}</div>
              )}
            </div>

            {/* Footer */}
            <div className="pt-1 flex items-center justify-between gap-3">
              <span className="text-[11px] text-ink-subtle">
                All keys stay strictly on this device and never sync to cloud.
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
        )}
        </div>
      </div>
    </div>
  );
}

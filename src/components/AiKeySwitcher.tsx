import { useState } from "react";
import { Key } from "lucide-react";
import { api } from "../api/client";
import type { AiSettingsView } from "../types";

interface AiKeySwitcherProps {
  aiSettings: AiSettingsView | null;
  onSettingsChange?: (next: AiSettingsView) => void;
  onManageKeys?: () => void;
}

export function AiKeySwitcher({
  aiSettings,
  onSettingsChange,
  onManageKeys,
}: AiKeySwitcherProps) {
  const [switching, setSwitching] = useState(false);

  const profiles = aiSettings?.profiles ?? [];
  const activeId = aiSettings?.active_profile_id ?? profiles[0]?.id ?? "";
  const activeProfile = profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null;
  const needsKey =
    !!activeProfile && !activeProfile.has_api_key && activeProfile.provider !== "custom";

  const handleSelect = async (profileId: string) => {
    if (!profileId || profileId === activeId) return;
    setSwitching(true);
    try {
      const updated = await api.setActiveAiProfile(profileId);
      onSettingsChange?.(updated);
    } finally {
      setSwitching(false);
    }
  };

  if (profiles.length === 0) {
    return (
      <div className="px-3 py-2.5 rounded-xl border border-urgent-border bg-urgent-bg flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-urgent-ink min-w-0 font-semibold">
          <Key className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">No API key saved yet</span>
        </div>
        {onManageKeys && (
          <button
            type="button"
            onClick={onManageKeys}
            className="pressable px-2.5 py-1 rounded-lg bg-teal text-on-brand text-xs font-bold shrink-0"
          >
            Add key
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`px-3 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
        needsKey
          ? "border-urgent-border bg-urgent-bg"
          : "border-line bg-teal-soft/60"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span
          className={`text-[11px] font-semibold shrink-0 ${
            needsKey ? "text-urgent-ink" : "text-teal-dark"
          }`}
        >
          {needsKey ? "Missing key:" : "Using:"}
        </span>
        <select
          aria-label="Active AI Key"
          disabled={switching}
          value={activeId}
          onChange={(e) => void handleSelect(e.target.value)}
          className="min-w-0 flex-1 max-w-[340px] px-2.5 py-1 rounded-lg border border-line bg-surface text-xs font-semibold text-ink outline-none disabled:opacity-60"
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} · {p.model_id}
              {!p.has_api_key && p.provider !== "custom" ? " (no key)" : ""}
            </option>
          ))}
        </select>
      </div>

      {onManageKeys && (
        <button
          type="button"
          onClick={onManageKeys}
          className={
            needsKey
              ? "pressable px-2.5 py-1 rounded-lg bg-teal text-on-brand text-xs font-bold shrink-0"
              : "text-xs font-bold text-teal-dark hover:underline shrink-0"
          }
        >
          {needsKey ? "Add key" : "Manage keys"}
        </button>
      )}
    </div>
  );
}

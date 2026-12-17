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
      <div className="p-2.5 rounded-xl border border-line bg-muted flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-ink-secondary min-w-0">
          <Key className="w-3.5 h-3.5 shrink-0 text-teal-dark" />
          <span className="truncate">No API key saved yet</span>
        </div>
        {onManageKeys && (
          <button
            type="button"
            onClick={onManageKeys}
            className="text-xs font-bold text-teal-dark hover:underline shrink-0"
          >
            Add API key
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="p-2.5 rounded-xl border border-line bg-muted flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className="text-[11px] font-semibold text-ink-secondary shrink-0">
          Active AI Key:
        </span>
        <select
          aria-label="Active AI Key"
          disabled={switching}
          value={activeId}
          onChange={(e) => void handleSelect(e.target.value)}
          className="min-w-0 flex-1 max-w-[340px] px-2.5 py-1.5 rounded-lg border border-line-strong bg-surface text-xs font-semibold text-ink outline-none disabled:opacity-60"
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
          className="text-xs font-bold text-teal-dark hover:underline shrink-0"
        >
          Manage keys
        </button>
      )}
    </div>
  );
}

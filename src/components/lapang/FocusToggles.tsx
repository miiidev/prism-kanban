import { Eye, Vibrate, Volume2 } from "lucide-react";
import { type Prefs, updatePrefs, usePrefs } from "../../lib/prefs";

const TOGGLES: Array<{
  key: keyof Prefs["focus"];
  label: string;
  Icon: typeof Eye;
  supported: () => boolean;
}> = [
  {
    key: "wakeLock",
    label: "Awake",
    Icon: Eye,
    supported: () => typeof navigator !== "undefined" && "wakeLock" in navigator,
  },
  {
    key: "chime",
    label: "Sound",
    Icon: Volume2,
    supported: () => true,
  },
  {
    key: "vibrate",
    label: "Vibrate",
    Icon: Vibrate,
    supported: () => typeof navigator !== "undefined" && "vibrate" in navigator,
  },
];

/** Screen-awake / sound / vibrate defaults persisted on this device. */
export function FocusToggles() {
  const { focus } = usePrefs();

  return (
    <div className="grid grid-cols-3 gap-2">
      {TOGGLES.map(({ key, label, Icon, supported }) => {
        const on = focus[key];
        const available = supported();
        return (
          <button
            key={key}
            type="button"
            role="switch"
            aria-checked={on}
            disabled={!available}
            title={available ? undefined : "Not supported on this device"}
            onClick={() => updatePrefs({ focus: { [key]: !on } })}
            className={`pressable inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] border text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              on
                ? "border-teal bg-teal-soft text-teal-dark"
                : "border-line bg-surface text-ink-subtle"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full shrink-0 ${
                on ? "bg-teal" : "border border-line-strong bg-transparent"
              }`}
            />
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

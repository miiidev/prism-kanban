import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";
import { useModalPresence } from "../lib/useAnimatedPresence";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: ReadonlyArray<{
  title: string;
  items: ReadonlyArray<{ label: string; keys: string }>;
}> = [
  {
    title: "Navigation",
    items: [
      { label: "Toggle Folders Sidebar", keys: "B" },
      { label: "Switch Boards / Schedule / Timetable", keys: "1 / 2 / 3" },
      { label: "Open Shortcuts Help", keys: "?" },
    ],
  },
  {
    title: "Boards & Import",
    items: [
      { label: "Import Brief from Clipboard", keys: "Ctrl + V" },
      { label: "Rename Task Inline", keys: "Double-click" },
      { label: "Close Drawer or Modal", keys: "Esc" },
    ],
  },
  {
    title: "Focus Timer",
    items: [
      { label: "Pause / Resume Timer", keys: "Space" },
      { label: "Add 15 Minutes", keys: "+" },
      { label: "Complete Session", keys: "Enter" },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const { mounted, closing } = useModalPresence(open, 170);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div
      className={`${closing ? "anim-backdrop-out pointer-events-none" : "anim-backdrop"} fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4`}
      style={{ backgroundColor: "rgba(5, 7, 10, 0.55)" }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        className={`${closing ? "anim-modal-responsive-out" : "anim-modal-responsive"} w-full max-w-[520px] rounded-t-[24px] md:rounded-2xl border border-line bg-surface p-5 md:p-6 space-y-4 shadow-modal`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center md:hidden -mt-1">
          <div className="w-9 h-1 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-teal-dark" />
            <h2 className="text-base font-bold text-ink">Keyboard Shortcuts & Quick Help</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1.5 rounded-lg text-ink-subtle hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              className="p-3.5 rounded-xl border border-line bg-canvas space-y-2"
            >
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                {group.title}
              </div>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-medium text-ink">{item.label}</span>
                    <kbd className="px-2 py-0.5 rounded-md border border-line-strong bg-surface font-mono text-[11px] font-bold text-ink shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

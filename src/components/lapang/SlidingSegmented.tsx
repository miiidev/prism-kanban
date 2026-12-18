interface SlidingSegmentedProps<T extends string> {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  uppercaseLabels?: boolean;
}

/**
 * Modern flat segmented control with GPU-composited sliding active pill (spring transition).
 */
export function SlidingSegmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  uppercaseLabels = false,
}: SlidingSegmentedProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = options.length;

  return (
    <div
      role="tablist"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      className="relative grid rounded-[10px] bg-muted p-0.5 select-none"
    >
      {/* Sliding Active Pill */}
      <div
        aria-hidden="true"
        style={{
          width: `calc((100% - 4px) / ${count})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-[8px] bg-surface transition-spring"
      />

      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 cursor-pointer rounded-[8px] font-sans font-semibold transition-colors duration-150 ${
              uppercaseLabels ? "uppercase " : ""
            }${
              size === "sm"
                ? "min-h-[28px] px-2.5 text-[11px]"
                : "min-h-[34px] px-3 text-xs"
            } ${isActive ? "text-ink" : "text-ink-secondary hover:text-ink"}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

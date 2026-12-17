# Design System (Prism Kanban)

## Themes & Color Strategy

- **Strategy:** Restrained product palette using Lapang's **Fresh Mint · Light** (mobile default) and **Charcoal Dark** (desktop default), plus 8 flat course palettes and Lemon quick-win accents.
- **Light (`:root[data-theme="light"]`):** Canvas `#F5FBF7`, Chrome `#E6F4EC`, Surface `#FFFFFF`, Border `#D5E6DC` / `#BCD4C6`, Ink `#10231A` / `#45604F` / `#587466`, Mint `#12B886` (`#06281C` ink-on-brand, `#087A55` Mint text, `#E3F8EE` Mint soft), Lemon `#FFD43B` / `#FFF6CC` / `#7A5A00`.
- **Dark (`:root[data-theme="dark"]`):** Canvas `#121416`, Chrome `#171A1E`, Surface `#1B1E21`, Elevated `#25292D`, Border `#2C3136` / `#3E444A`, Ink `#ECEEF0` / `#AEB4BA` / `#8D949B`, Mint `#34D399` (`#03251A` ink-on-brand, `#6EE7B7` Mint text, `#14302A` Mint soft).

## Typography

- **Primary Sans:** `Geist`, `Inter`, `system-ui`, `sans-serif`
- **Monospace (time, durations, metadata):** `Geist Mono`, `ui-monospace`, `monospace` (`font-variant-numeric: tabular-nums`)
- **Scale:** Fixed rem/px product scale (`20px–24px` page headings with `tracking-[-0.02em]`, `14px–16px` card titles, `12px–13px` body, `10px–11px` mono metadata).

## Layout, Spacing & Elevation

- **Spacing:** 4px base grid (`4, 8, 12, 16, 20, 24px`).
- **Radius:** `8px` controls, `10px–12px` buttons/inputs, `14px–16px` cards/containers, `999px` pills/FAB.
- **Borders:** Flat `1px solid` (`border-line` / `border-line-strong`). No wide drop shadows paired with 1px borders on standard cards; shadows reserved for modals (`shadow-modal`) and overlays (`shadow-overlay`).
- **Z-index Scale:** `z-10` sticky/headers, `z-20` live time needle / scroll chevrons, `z-30` drawers/popovers, `z-40` import modal, `z-50` settings/focus/toast.

## Shared Components

- `SlidingSegmented`: GPU-composited sliding pill segmented switcher (`NOW | WEEK`, `TIMELINE | LIST`, `GRID | LIST`, `Sign in | Create account`).
- `EditScheduleButton` & `EditModeBanner`: Explicit lock/edit toggle preventing accidental touch-drag during mobile scroll.
- `WeeklyClassGrid` & `WeeklyClassCard`: Proportional hourly timetable with ProReg-style 2-line course codes and dashed *lapang* gaps.
- `AuthScreen`: Mobile-first Sign-In / Create Account entry screen with Google OAuth, email/password, password reset, and device-only mode.

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
      boxShadow: {
        overlay: "0 12px 32px rgba(16, 35, 26, 0.14), 0 2px 6px rgba(16, 35, 26, 0.06)",
        modal: "0 16px 40px rgba(16, 35, 26, 0.16), 0 4px 12px rgba(16, 35, 26, 0.08)",
      },
      colors: {
        canvas: "var(--color-bg-canvas)",
        surface: "var(--color-bg-surface)",
        muted: "var(--color-bg-chrome)",
        ink: "var(--color-text-primary)",
        "ink-secondary": "var(--color-text-secondary)",
        "ink-subtle": "var(--color-text-muted)",
        "on-brand": "var(--color-text-on-accent)",
        teal: "var(--color-accent-primary)",
        "teal-hover": "var(--color-accent-hover)",
        "teal-dark": "var(--color-accent-text)",
        "teal-soft": "var(--color-accent-subtle)",
        "teal-tint": "var(--brand-teal-tint)",
        line: "var(--color-border-subtle)",
        "line-strong": "var(--color-border-default)",
        lemon: "var(--accent-lemon)",
        "lemon-soft": "var(--accent-lemon-soft)",
        "lemon-ink": "var(--accent-lemon-ink)",
        urgent: "var(--urgent)",
        "urgent-bg": "var(--urgent-bg)",
        "urgent-border": "var(--urgent-border)",
        "urgent-ink": "var(--urgent-ink)",
        danger: "var(--danger)",
        "danger-bg": "var(--danger-bg)",
        "danger-border": "var(--danger-border)",
        "danger-ink": "var(--danger-ink)",
      },
    },
  },
  plugins: [],
};

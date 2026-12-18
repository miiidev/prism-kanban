import { useState } from "react";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Moon, Shield, Sun } from "lucide-react";
import { isTauri } from "../api/client";
import { formatFirebaseAuthError, type CloudSyncState } from "../lib/sync/syncEngine";
import type { ThemeMode } from "../types";
import { SlidingSegmented } from "./lapang/SlidingSegmented";

interface AuthScreenProps {
  sync: CloudSyncState;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onContinueLocal: () => void;
  onAuthenticated: () => Promise<void>;
}

function PrismMark() {
  return (
    <div
      className="w-11 h-11 rounded-xl bg-teal text-on-brand flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <rect x="4" y="4" width="4.5" height="16" rx="1.5" fill="currentColor" />
        <rect x="10" y="4" width="4.5" height="10.5" rx="1.5" fill="currentColor" />
        <rect x="16" y="4" width="4.5" height="13.5" rx="1.5" fill="currentColor" />
        <circle cx="12.25" cy="18" r="1.75" fill="#FFD43B" />
      </svg>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AuthScreen({
  sync,
  theme,
  onToggleTheme,
  onContinueLocal,
  onAuthenticated,
}: AuthScreenProps) {
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<"email" | "google" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy("email");
    setError(null);
    setNotice(null);
    try {
      if (authMode === "signup") {
        await sync.signUpEmail(email, password);
      } else {
        await sync.signInEmail(email, password);
      }
      await onAuthenticated();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleGoogle = async () => {
    setBusy("google");
    setError(null);
    setNotice(null);
    try {
      await sync.signInGoogle();
      await onAuthenticated();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setError("Enter your email address above first so we can send a reset link.");
      return;
    }
    setBusy("reset");
    setError(null);
    setNotice(null);
    try {
      await sync.resetPassword(email);
      setNotice(`Password reset link sent to ${email.trim()}.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-canvas text-ink flex flex-col justify-between px-5 pt-safe pb-safe">
      {/* Top Bar */}
      <header className="w-full max-w-[420px] mx-auto pt-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <PrismMark />
          <span className="text-[15px] font-bold tracking-[-0.015em] text-ink">
            Prism Kanban
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="pressable w-11 h-11 rounded-xl border border-line bg-surface flex items-center justify-center text-ink-secondary hover:text-ink"
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      {/* Main Centered Form */}
      <main className="w-full max-w-[400px] mx-auto my-auto py-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-[26px] leading-[1.2] font-bold tracking-[-0.025em] text-balance text-ink">
            {authMode === "signin" ? "Welcome back" : "Create your account"}
          </h1>
          <p className="text-[14px] leading-relaxed text-ink-secondary">
            Sync your schedule, timetable, and boards across PC and phone.
          </p>
        </div>

        <SlidingSegmented
          value={authMode}
          onChange={(next) => {
            setAuthMode(next);
            setError(null);
            setNotice(null);
          }}
          options={[
            { value: "signin", label: "Sign in" },
            { value: "signup", label: "Create account" },
          ]}
        />

        {/* Google Sign-In on Desktop (browser handoff) & Web/Mobile */}
        <button
          type="button"
          disabled={busy !== null}
          onClick={handleGoogle}
          className="pressable w-full min-h-[48px] px-4 rounded-xl border border-line-strong bg-surface text-ink text-[14px] font-semibold flex items-center justify-center gap-2.5 hover:bg-muted disabled:opacity-60"
        >
          {busy === "google" ? (
            <Loader2 className="w-4 h-4 animate-spin text-teal-dark" />
          ) : (
            <GoogleGlyph />
          )}
          <span>
            {busy === "google" && isTauri()
              ? "Complete sign-in in your browser..."
              : "Continue with Google"}
          </span>
        </button>

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-line" />
          <span className="text-[11px] font-medium text-ink-subtle">
            or continue with email
          </span>
          <div className="h-px flex-1 bg-line" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-[13px] font-semibold text-ink">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@university.edu.my"
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-line-strong bg-surface text-[15px] text-ink placeholder:text-ink-subtle outline-none transition-colors focus:border-teal"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="block text-[13px] font-semibold text-ink">
                Password
              </label>
              {authMode === "signin" && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleResetPassword}
                  className="text-[12px] font-semibold text-teal-dark hover:underline py-1"
                >
                  {busy === "reset" ? "Sending..." : "Forgot password?"}
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={authMode === "signin" ? "current-password" : "new-password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authMode === "signin" ? "Enter your password" : "At least 6 characters"}
                className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl border border-line-strong bg-surface text-[15px] text-ink placeholder:text-ink-subtle outline-none transition-colors focus:border-teal"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 w-10 h-10 rounded-lg flex items-center justify-center text-ink-secondary hover:text-ink"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="anim-popover p-3 rounded-xl border border-danger-border bg-danger-bg text-[13px] font-medium text-danger-ink flex items-center justify-between gap-2"
            >
              <span>{error}</span>
              {authMode === "signin" && email.trim() && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleResetPassword}
                  className="px-2.5 py-1 rounded-lg border border-line bg-surface text-xs font-bold text-teal-dark shrink-0 hover:bg-muted"
                >
                  Send reset link
                </button>
              )}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="anim-popover p-3 rounded-xl border border-teal bg-teal-soft text-[13px] font-medium text-teal-dark flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy !== null}
            className="pressable w-full min-h-[48px] px-4 rounded-xl bg-teal text-on-brand text-[15px] font-bold flex items-center justify-center gap-2 hover:bg-teal-hover disabled:opacity-60"
          >
            {busy === "email" ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{authMode === "signin" ? "Sign in" : "Create account"}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={onContinueLocal}
            className="min-h-[44px] px-3 text-[13px] font-semibold text-ink-secondary hover:text-ink hover:underline"
          >
            Continue on this device only
          </button>
        </div>
      </main>

      {/* Quiet Device-Only Guarantee Footer */}
      <footer className="w-full max-w-[400px] mx-auto pb-5 flex items-center justify-center gap-2 text-[12px] text-ink-subtle text-center">
        <Shield className="w-3.5 h-3.5 shrink-0 text-teal-dark" />
        <span>Your AI API keys stay on this device and never sync to the cloud.</span>
      </footer>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Shield } from "lucide-react";
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { getFirebaseAuth } from "../lib/sync/firebase";
import { formatFirebaseAuthError } from "../lib/sync/syncEngine";

export const DESKTOP_AUTH_STORAGE_KEY = "prism:desktop_auth_pending";

interface DesktopAuthBridgeProps {
  port: number;
  state: string;
  fromRedirect?: boolean;
}

async function deliverTokensToDesktop(
  port: number,
  state: string,
  idToken: string | null,
  accessToken: string | null
): Promise<void> {
  if (!idToken && !accessToken) {
    throw new Error("Google sign-in did not return an OAuth token.");
  }

  try {
    window.sessionStorage.removeItem(DESKTOP_AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }

  const callbackUrl = `http://127.0.0.1:${port}/callback`;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(callbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, idToken, accessToken }),
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);
    if (!res.ok) {
      throw new Error(`Desktop app returned status ${res.status}`);
    }
  } catch {
    window.clearTimeout(timeoutId);
    const form = document.createElement("form");
    form.method = "POST";
    form.action = callbackUrl;
    for (const [name, value] of [
      ["state", state],
      ["idToken", idToken ?? ""],
      ["accessToken", accessToken ?? ""],
    ] as const) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  }
}

export function DesktopAuthBridge({ port, state, fromRedirect = false }: DesktopAuthBridgeProps) {
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("Completing sign-in...");
  const [checkingRedirect, setCheckingRedirect] = useState(true);
  const [done, setDone] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const persistPending = useCallback(() => {
    try {
      window.sessionStorage.setItem(
        DESKTOP_AUTH_STORAGE_KEY,
        JSON.stringify({ port, state })
      );
    } catch {
      // Ignore storage errors
    }
  }, [port, state]);

  useEffect(() => {
    let active = true;
    (async () => {
      const auth = getFirebaseAuth();
      if (!auth) {
        if (active) setCheckingRedirect(false);
        return;
      }
      try {
        const result = await getRedirectResult(auth);
        if (!active) return;
        if (result) {
          const cred = GoogleAuthProvider.credentialFromResult(result);
          await deliverTokensToDesktop(
            port,
            state,
            cred?.idToken ?? null,
            cred?.accessToken ?? null
          );
          if (active) {
            setSignedInEmail(result.user.email ?? null);
            setDone(true);
          }
        } else if (fromRedirect) {
          try {
            window.sessionStorage.removeItem(DESKTOP_AUTH_STORAGE_KEY);
          } catch {
            // Ignore
          }
          setError(
            "Your browser blocked popups and third-party redirect cookies. Allow popups for lapang-mauve.vercel.app and click Continue with Google again."
          );
        }
      } catch (err) {
        if (active) setError(formatFirebaseAuthError(err));
      } finally {
        if (active) setCheckingRedirect(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [port, state, fromRedirect]);

  const handleGoogleRedirect = async () => {
    setBusy(true);
    setError(null);
    try {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase is not configured for this web app.");
      persistPending();
      await signInWithRedirect(auth, new GoogleAuthProvider());
    } catch (err) {
      setError(formatFirebaseAuthError(err));
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setStatusText("Opening Google sign-in...");
    setError(null);
    try {
      const auth = getFirebaseAuth();
      if (!auth) {
        throw new Error("Firebase is not configured for this web app.");
      }

      persistPending();
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      setStatusText("Sending sign-in to Prism Kanban Desktop...");
      const cred = GoogleAuthProvider.credentialFromResult(result);
      await deliverTokensToDesktop(
        port,
        state,
        cred?.idToken ?? null,
        cred?.accessToken ?? null
      );
      setSignedInEmail(result.user.email ?? null);
      setDone(true);
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-canvas text-ink flex flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-[420px] rounded-2xl border border-line bg-surface p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-teal text-on-brand flex items-center justify-center shrink-0">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <rect x="4" y="4" width="4.5" height="16" rx="1.5" fill="currentColor" />
              <rect x="10" y="4" width="4.5" height="10.5" rx="1.5" fill="currentColor" />
              <rect x="16" y="4" width="4.5" height="13.5" rx="1.5" fill="currentColor" />
              <circle cx="12.25" cy="18" r="1.75" fill="#FFD43B" />
            </svg>
          </div>
          <div>
            <div className="text-[15px] font-bold text-ink">Prism Kanban</div>
            <div className="text-[12px] text-ink-secondary">Desktop Google Sign-In</div>
          </div>
        </div>

        {checkingRedirect ? (
          <div className="py-6 flex items-center justify-center gap-2 text-[13px] text-ink-secondary">
            <Loader2 className="w-4 h-4 animate-spin text-teal-dark" />
            <span>Completing Google sign-in...</span>
          </div>
        ) : done ? (
          <div className="p-4 rounded-xl border border-teal bg-teal-soft space-y-2">
            <div className="flex items-center gap-2 text-[14px] font-bold text-teal-dark">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{signedInEmail ? `Signed in as ${signedInEmail}!` : "Signed in!"}</span>
            </div>
            <p className="text-[13px] text-ink leading-relaxed">
              You can close this browser tab and return to Prism Kanban Desktop.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <h1 className="text-[20px] font-bold tracking-[-0.02em] text-ink">
                Sign in to Prism Kanban Desktop
              </h1>
              <p className="text-[13px] text-ink-secondary leading-relaxed">
                Complete Google sign-in here in your browser, then return to the desktop app.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl border border-danger-border bg-danger-bg text-[13px] font-medium text-danger-ink"
              >
                {error}
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="pressable w-full min-h-[48px] px-4 rounded-xl bg-teal text-on-brand text-[14px] font-bold flex items-center justify-center gap-2.5 hover:bg-teal-hover disabled:opacity-60"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{statusText}</span>
                  </>
                ) : (
                  <>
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
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleRedirect()}
                className="w-full min-h-[36px] text-[12px] font-semibold text-ink-secondary hover:text-ink hover:underline disabled:opacity-50"
              >
                Try full-page redirect instead
              </button>
            </div>
          </>
        )}

        <div className="pt-1 flex items-center justify-center gap-2 text-[11px] text-ink-subtle text-center">
          <Shield className="w-3.5 h-3.5 shrink-0 text-teal-dark" />
          <span>Tokens are handed off directly to 127.0.0.1 on your PC.</span>
        </div>
      </div>
    </div>
  );
}

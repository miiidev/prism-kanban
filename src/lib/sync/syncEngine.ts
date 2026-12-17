import { useCallback, useEffect, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { api, isTauri } from "../../api/client";
import type { SyncStatus, WorkspaceSnapshot } from "../../types";
import { getFirebaseAuth, getFirebaseDb, isFirebaseConfigured } from "./firebase";

export interface CloudSyncState {
  configured: boolean;
  authLoading: boolean;
  user: User | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
  pushNow: () => Promise<void>;
  syncNow: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password. Please check and try again.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Use a password with at least 6 characters.";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network unavailable. You can continue on this device and sync later.";
    case "auth/popup-closed-by-user":
      return "Google sign-in was cancelled.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in popup. Allow popups for this site in your browser address bar, then click Continue with Google again.";
    default:
      return err instanceof Error ? err.message : String(err);
  }
}

function sanitizeSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    folders: snapshot.folders ?? [],
    columns: snapshot.columns ?? [],
    tasks: snapshot.tasks ?? [],
    timetable: snapshot.timetable ?? null,
    sessions: snapshot.sessions ?? [],
    exported_at: snapshot.exported_at || new Date().toISOString(),
  };
}

export async function pushWorkspaceToCloud(
  uid: string,
  snapshot: WorkspaceSnapshot
): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  const clean = sanitizeSnapshot(snapshot);
  await setDoc(doc(db, "users", uid, "prism", "workspace"), clean, { merge: false });
}

export function useCloudSync(onRemoteMerged: () => Promise<void>): CloudSyncState {
  const configured = isFirebaseConfigured();
  const [authLoading, setAuthLoading] = useState<boolean>(configured);
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SyncStatus>(
    !configured ? "local" : typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastAppliedExportRef = useRef<string>("");

  useEffect(() => {
    const onOnline = () => {
      if (user) setStatus("synced");
      else setStatus("local");
    };
    const onOffline = () => setStatus("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [user]);

  useEffect(() => {
    if (!configured) {
      setAuthLoading(false);
      return;
    }
    const auth = getFirebaseAuth();
    if (!auth) {
      setAuthLoading(false);
      return;
    }
    if (!isTauri()) {
      void getRedirectResult(auth).catch(() => {});
    }
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
      if (!u) {
        setStatus(navigator.onLine ? "local" : "offline");
      }
    });
  }, [configured]);

  useEffect(() => {
    if (!configured || !user) return;
    const db = getFirebaseDb();
    if (!db) return;

    const ref = doc(db, "users", user.uid, "prism", "workspace");
    const unsub = onSnapshot(
      ref,
      async (snap) => {
        if (!snap.exists()) return;
        const remote = snap.data() as WorkspaceSnapshot;
        if (!remote || remote.exported_at === lastAppliedExportRef.current) return;
        lastAppliedExportRef.current = remote.exported_at;
        try {
          setStatus("syncing");
          await api.importWorkspaceJson(sanitizeSnapshot(remote));
          await onRemoteMerged();
          setLastSyncedAt(new Date().toISOString());
          setStatus(navigator.onLine ? "synced" : "offline");
          setError(null);
        } catch (err) {
          setStatus("error");
          setError(err instanceof Error ? err.message : String(err));
        }
      },
      (err) => {
        setStatus(navigator.onLine ? "error" : "offline");
        setError(err.message);
      }
    );

    return () => unsub();
  }, [configured, user, onRemoteMerged]);

  const pushNow = useCallback(async () => {
    if (!configured || !user) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }
    try {
      setStatus("syncing");
      const snapshot = await api.exportWorkspaceJson();
      lastAppliedExportRef.current = snapshot.exported_at;
      await pushWorkspaceToCloud(user.uid, snapshot);
      setLastSyncedAt(new Date().toISOString());
      setStatus("synced");
      setError(null);
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [configured, user]);

  const syncNow = useCallback(async () => {
    if (!configured || !user) return;
    const db = getFirebaseDb();
    if (!db) return;
    try {
      setStatus("syncing");
      const snap = await getDoc(doc(db, "users", user.uid, "prism", "workspace"));
      if (snap.exists()) {
        const remote = snap.data() as WorkspaceSnapshot;
        lastAppliedExportRef.current = remote.exported_at;
        await api.importWorkspaceJson(sanitizeSnapshot(remote));
        await onRemoteMerged();
      }
      const merged = await api.exportWorkspaceJson();
      lastAppliedExportRef.current = merged.exported_at;
      await pushWorkspaceToCloud(user.uid, merged);
      setLastSyncedAt(new Date().toISOString());
      setStatus("synced");
      setError(null);
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [configured, user, onRemoteMerged]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    const res = await signInWithEmailAndPassword(auth, email.trim(), password);
    setUser(res.user);
    setAuthLoading(false);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
    setUser(res.user);
    setAuthLoading(false);
  }, []);

  const signInGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");

    if (isTauri()) {
      const bridgeBaseUrl =
        (import.meta.env.VITE_DESKTOP_AUTH_URL as string | undefined)?.trim() ||
        (import.meta.env.DEV ? window.location.origin : "https://lapang-mauve.vercel.app");
      const { invoke } = await import("@tauri-apps/api/core");
      const tokens = await invoke<{
        id_token?: string | null;
        access_token?: string | null;
      }>("start_desktop_google_auth", { bridgeBaseUrl });
      const credential = GoogleAuthProvider.credential(
        tokens.id_token ?? null,
        tokens.access_token ?? null
      );
      const res = await signInWithCredential(auth, credential);
      setUser(res.user);
      setAuthLoading(false);
      return;
    }

    const res = await signInWithPopup(auth, new GoogleAuthProvider());
    setUser(res.user);
    setAuthLoading(false);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const signOutUser = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
  }, []);

  return {
    configured,
    authLoading,
    user,
    status,
    lastSyncedAt,
    error,
    pushNow,
    syncNow,
    signInEmail,
    signUpEmail,
    signInGoogle,
    resetPassword,
    signOutUser,
  };
}

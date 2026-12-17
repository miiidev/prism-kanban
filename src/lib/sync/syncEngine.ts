import { useCallback, useEffect, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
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
  user: User | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
  pushNow: () => Promise<void>;
  syncNow: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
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
    if (!configured) return;
    const auth = getFirebaseAuth();
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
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
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    await createUserWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signInGoogle = useCallback(async () => {
    if (isTauri()) {
      throw new Error("Use Email/Password sign-in inside the Windows desktop app.");
    }
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    await signInWithPopup(auth, new GoogleAuthProvider());
  }, []);

  const signOutUser = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
  }, []);

  return {
    configured,
    user,
    status,
    lastSyncedAt,
    error,
    pushNow,
    syncNow,
    signInEmail,
    signUpEmail,
    signInGoogle,
    signOutUser,
  };
}

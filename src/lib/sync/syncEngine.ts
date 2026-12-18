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
import {
  api,
  isTauri,
  onWorkspaceMutated,
  runWithoutSyncNotification,
} from "../../api/client";
import type { SyncStatus, WorkspaceSnapshot } from "../../types";
import { getFirebaseAuth, getFirebaseDb, isFirebaseConfigured } from "./firebase";
import {
  computeWorkspaceSignature,
  filterSnapshotByTombstones,
  getHasLocalEdits,
  getSyncDirty,
  loadTombstones,
  mergeTombstones,
  pruneTombstones,
  sanitizeSnapshotForLocal,
  saveTombstones,
  setSyncDirty,
} from "./tombstones";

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

export async function pushWorkspaceToCloud(
  uid: string,
  snapshot: WorkspaceSnapshot
): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  const clean: WorkspaceSnapshot = {
    ...sanitizeSnapshotForLocal(snapshot),
    ...(snapshot.deleted ? { deleted: snapshot.deleted } : {}),
    ...(snapshot.updated_by ? { updated_by: snapshot.updated_by } : {}),
  };
  await setDoc(doc(db, "users", uid, "prism", "workspace"), clean, { merge: false });
}

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `client_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

const PERIODIC_SYNC_MS = 2 * 60 * 1000;
const FOCUS_SYNC_COOLDOWN_MS = 30 * 1000;

export function useCloudSync(onRemoteMerged: () => Promise<void>): CloudSyncState {
  const configured = isFirebaseConfigured();
  const [authLoading, setAuthLoading] = useState<boolean>(configured);
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SyncStatus>(
    !configured ? "local" : typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "local"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userRef = useRef<User | null>(null);
  const clientIdRef = useRef<string>(makeClientId());
  const onRemoteMergedRef = useRef(onRemoteMerged);
  onRemoteMergedRef.current = onRemoteMerged;

  const initialSyncDoneRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);
  const pushInFlightRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const pendingRepushRef = useRef(false);
  const lastPushedExportRef = useRef("");
  const lastSyncedSignatureRef = useRef("");
  const lastSyncCheckMsRef = useRef(0);

  const applyRemoteSnapshot = useCallback(
    async (
      remote: WorkspaceSnapshot,
      options: { replaceUntouchedSeed: boolean }
    ): Promise<{ mergedDiffersFromRemote: boolean }> => {
      const mergedTombstones = mergeTombstones(loadTombstones(), remote.deleted);
      saveTombstones(mergedTombstones);
      const filteredRemote = filterSnapshotByTombstones(remote, mergedTombstones);

      await runWithoutSyncNotification(async () => {
        if (options.replaceUntouchedSeed && filteredRemote.folders.length > 0) {
          const localSeed = await api.exportWorkspaceJson();
          for (const f of localSeed.folders) {
            if (f.parent_id === null) {
              await api.deleteFolder(f.id);
            }
          }
        }

        await api.importWorkspaceJson(sanitizeSnapshotForLocal(filteredRemote));

        const localAfterImport = await api.exportWorkspaceJson();
        const deletedFolderIds = new Set<string>();
        for (const f of localAfterImport.folders) {
          const deletedAt = mergedTombstones.folders[f.id];
          if (deletedAt && (f.updated_at || f.created_at || "") <= deletedAt) {
            deletedFolderIds.add(f.id);
            await api.deleteFolder(f.id);
          }
        }

        for (const c of localAfterImport.columns) {
          if (deletedFolderIds.has(c.folder_id)) continue;
          const deletedAt = mergedTombstones.columns[c.id];
          if (deletedAt && (c.updated_at || "") <= deletedAt) {
            await api.deleteColumn(c.id);
          }
        }

        const afterCols = await api.exportWorkspaceJson();
        const validColIds = new Set(afterCols.columns.map((c) => c.id));
        for (const t of afterCols.tasks) {
          if (!validColIds.has(t.column_id)) continue;
          const deletedAt = mergedTombstones.tasks[t.id];
          if (deletedAt && (t.updated_at || t.created_at || "") <= deletedAt) {
            await api.deleteTask(t.id);
          }
        }

        const afterTasks = await api.exportWorkspaceJson();
        const validTaskIds = new Set(afterTasks.tasks.map((t) => t.id));
        if (Array.isArray(filteredRemote.sessions)) {
          const validRemoteSessions = filteredRemote.sessions.filter((s) =>
            validTaskIds.has(s.task_id)
          );
          if (
            options.replaceUntouchedSeed ||
            validRemoteSessions.length > 0 ||
            (afterTasks.sessions.length > 0 && !getSyncDirty())
          ) {
            await api.replaceScheduledSessions(validRemoteSessions);
          }
        }
      });

      const localAfter = await api.exportWorkspaceJson();
      const localSig = computeWorkspaceSignature(localAfter, mergedTombstones);
      const remoteSig = computeWorkspaceSignature(filteredRemote, mergedTombstones);
      lastSyncedSignatureRef.current = localSig;
      return { mergedDiffersFromRemote: localSig !== remoteSig };
    },
    []
  );

  const pushWorkspaceNow = useCallback(
    async (uidOverride?: string) => {
      const uid = uidOverride ?? userRef.current?.uid;
      if (!configured || !uid) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncDirty(true);
        setStatus("offline");
        return;
      }
      if (pushInFlightRef.current) {
        pendingRepushRef.current = true;
        return;
      }
      pushInFlightRef.current = true;
      try {
        do {
          pendingRepushRef.current = false;
          setStatus("syncing");
          const snapshot = await api.exportWorkspaceJson();
          const tombstones = pruneTombstones(loadTombstones());
          saveTombstones(tombstones);
          const payload: WorkspaceSnapshot = {
            ...sanitizeSnapshotForLocal(snapshot),
            deleted: tombstones,
            updated_by: clientIdRef.current,
          };
          lastPushedExportRef.current = payload.exported_at;
          await pushWorkspaceToCloud(uid, payload);
          lastSyncedSignatureRef.current = computeWorkspaceSignature(payload, tombstones);
          lastSyncCheckMsRef.current = Date.now();
          setSyncDirty(false);
          setLastSyncedAt(new Date().toISOString());
          setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "synced");
          setError(null);
        } while (pendingRepushRef.current);
      } catch (err) {
        setSyncDirty(true);
        setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        pushInFlightRef.current = false;
      }
    },
    [configured]
  );

  const scheduleAutoPush = useCallback(
    (delayMs = 600) => {
      setSyncDirty(true);
      if (!configured || !userRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
      }
      pushTimerRef.current = window.setTimeout(() => {
        pushTimerRef.current = null;
        void pushWorkspaceNow();
      }, delayMs);
    },
    [configured, pushWorkspaceNow]
  );

  const pushNow = useCallback(async () => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    await pushWorkspaceNow();
  }, [pushWorkspaceNow]);

  const syncNow = useCallback(async () => {
    const activeUser = userRef.current;
    if (!configured || !activeUser) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }
    const db = getFirebaseDb();
    if (!db) return;
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    try {
      setStatus("syncing");
      const snap = await getDoc(doc(db, "users", activeUser.uid, "prism", "workspace"));
      if (snap.exists()) {
        const remote = snap.data() as WorkspaceSnapshot;
        const replaceUntouchedSeed =
          !initialSyncDoneRef.current && !getHasLocalEdits() && !getSyncDirty();
        const { mergedDiffersFromRemote } = await applyRemoteSnapshot(remote, {
          replaceUntouchedSeed,
        });
        initialSyncDoneRef.current = true;
        await onRemoteMergedRef.current();
        if (mergedDiffersFromRemote || getSyncDirty()) {
          await pushWorkspaceNow(activeUser.uid);
        } else {
          lastSyncCheckMsRef.current = Date.now();
          setSyncDirty(false);
          setLastSyncedAt(new Date().toISOString());
          setStatus(navigator.onLine ? "synced" : "offline");
          setError(null);
        }
      } else {
        initialSyncDoneRef.current = true;
        await pushWorkspaceNow(activeUser.uid);
      }
    } catch (err) {
      setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      syncInFlightRef.current = false;
    }
  }, [applyRemoteSnapshot, configured, pushWorkspaceNow]);

  useEffect(() => {
    const unsub = onWorkspaceMutated(() => {
      scheduleAutoPush(600);
    });
    return () => {
      unsub();
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
    };
  }, [scheduleAutoPush]);

  useEffect(() => {
    const onOnline = () => {
      if (!userRef.current) {
        setStatus("local");
        return;
      }
      if (getSyncDirty()) {
        void syncNow();
      } else {
        setStatus("synced");
      }
    };
    const onOffline = () => setStatus("offline");
    const flushIfDirty = () => {
      if (!userRef.current) return;
      if (pushTimerRef.current !== null || getSyncDirty()) {
        if (pushTimerRef.current !== null) {
          window.clearTimeout(pushTimerRef.current);
          pushTimerRef.current = null;
        }
        void pushWorkspaceNow();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushIfDirty();
        return;
      }
      if (document.visibilityState === "visible" && userRef.current && navigator.onLine) {
        if (getSyncDirty() || Date.now() - lastSyncCheckMsRef.current >= FOCUS_SYNC_COOLDOWN_MS) {
          void syncNow();
        }
      }
    };
    const intervalId = window.setInterval(() => {
      if (
        userRef.current &&
        typeof navigator !== "undefined" &&
        navigator.onLine &&
        document.visibilityState === "visible"
      ) {
        void syncNow();
      }
    }, PERIODIC_SYNC_MS);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", flushIfDirty);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pagehide", flushIfDirty);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [pushWorkspaceNow, syncNow]);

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
      userRef.current = u;
      setUser(u);
      setAuthLoading(false);
      if (!u) {
        initialSyncDoneRef.current = false;
        setStatus(navigator.onLine ? "local" : "offline");
      }
    });
  }, [configured]);

  useEffect(() => {
    if (!configured || !user) return;
    const db = getFirebaseDb();
    if (!db) return;

    initialSyncDoneRef.current = false;
    setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "syncing");

    const ref = doc(db, "users", user.uid, "prism", "workspace");
    const unsub = onSnapshot(
      ref,
      async (snap) => {
        if (!snap.exists()) {
          if (!initialSyncDoneRef.current) {
            initialSyncDoneRef.current = true;
            await pushWorkspaceNow(user.uid);
          }
          return;
        }

        if (initialSyncDoneRef.current && snap.metadata.hasPendingWrites) {
          return;
        }

        const remote = snap.data() as WorkspaceSnapshot;
        if (!remote) return;

        if (
          initialSyncDoneRef.current &&
          remote.updated_by === clientIdRef.current &&
          remote.exported_at === lastPushedExportRef.current
        ) {
          return;
        }

        try {
          setStatus("syncing");
          if (!initialSyncDoneRef.current) {
            const replaceUntouchedSeed = !getHasLocalEdits() && !getSyncDirty();
            const { mergedDiffersFromRemote } = await applyRemoteSnapshot(remote, {
              replaceUntouchedSeed,
            });
            initialSyncDoneRef.current = true;
            await onRemoteMergedRef.current();
            if (mergedDiffersFromRemote || getSyncDirty()) {
              await pushWorkspaceNow(user.uid);
            } else {
              lastSyncCheckMsRef.current = Date.now();
              setSyncDirty(false);
              setLastSyncedAt(new Date().toISOString());
              setStatus(navigator.onLine ? "synced" : "offline");
              setError(null);
            }
          } else {
            await applyRemoteSnapshot(remote, { replaceUntouchedSeed: false });
            await onRemoteMergedRef.current();
            lastSyncCheckMsRef.current = Date.now();
            setLastSyncedAt(new Date().toISOString());
            setStatus(navigator.onLine ? "synced" : "offline");
            setError(null);
            if (getSyncDirty()) {
              scheduleAutoPush(400);
            }
          }
        } catch (err) {
          setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
          setError(err instanceof Error ? err.message : String(err));
        }
      },
      (err) => {
        setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
        setError(err.message);
      }
    );

    return () => unsub();
  }, [applyRemoteSnapshot, configured, pushWorkspaceNow, scheduleAutoPush, user]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    const res = await signInWithEmailAndPassword(auth, email.trim(), password);
    userRef.current = res.user;
    setUser(res.user);
    setAuthLoading(false);
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not configured in .env");
    const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
    userRef.current = res.user;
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
      userRef.current = res.user;
      setUser(res.user);
      setAuthLoading(false);
      return;
    }

    const res = await signInWithPopup(auth, new GoogleAuthProvider());
    userRef.current = res.user;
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
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    userRef.current = null;
    initialSyncDoneRef.current = false;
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

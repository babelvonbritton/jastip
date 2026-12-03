"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { version as APP_VERSION } from "../../package.json";
import Modal from "./Modal";
import {
  UPDATE_APPLY_TIMEOUT_MS,
  UPDATE_CHECK_DEBOUNCE_MS,
  UPDATE_CHECK_INTERVAL_MS,
  compareVersions,
  fetchVersionManifest,
  hasOpenModal,
  reloadPage,
  type VersionManifest,
} from "@/lib/updates";

// Update state machine (v1.0.4): the deployed version is detected
// in the background and the user chooses when to apply it.
//
// Detection has two signals. The authoritative one is the
// build-time version.json (fetched with no-store — the live sw.js
// is edge-cached up to 4h, so a worker-only check could lag a
// deploy by hours). The service worker is the trigger: every check
// also calls registration.update(), and an `updatefound` event
// re-fetches the manifest. Awaiting worker? With skipWaiting the
// new worker activates on install, so apply is a reload — the
// SKIP_WAITING message is belt-and-braces for a worker still
// waiting when the user taps Perbarui.
//
// Dismissal is in-memory only: "Nanti" hides the banner for this
// session; the next launch detects the pending version again and
// the banner returns. The Settings entry is the persistent place
// to update, so it never hides. IndexedDB data is never touched
// by any of this — an update swaps code only, and the old version
// keeps working against the same data while one is pending.
//
// Honest limit: this defers the update within the session, it does
// not freeze the version. A fresh start always loads the newest
// deployed version — the value is "no surprise while working".

export type UpdateStatus = "checking" | "up-to-date" | "available" | "unknown";

export interface AppUpdate {
  currentVersion: string;
  status: UpdateStatus;
  availableVersion: string | null;
  notes: string;
  // Banner visibility: available, and not dismissed this session.
  showBanner: boolean;
  checking: boolean;
  checkForUpdate: (force?: boolean) => Promise<void>;
  dismiss: () => void;
  applyUpdate: () => void;
}

const DEFAULT_UPDATE: AppUpdate = {
  currentVersion: APP_VERSION,
  status: "unknown",
  availableVersion: null,
  notes: "",
  showBanner: false,
  checking: false,
  checkForUpdate: async () => {},
  dismiss: () => {},
  applyUpdate: () => {},
};

const AppUpdateContext = createContext<AppUpdate>(DEFAULT_UPDATE);

export function useAppUpdate(): AppUpdate {
  return useContext(AppUpdateContext);
}

export default function AppUpdateProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus>("checking");
  const [available, setAvailable] = useState<VersionManifest | null>(null);
  // In-memory only (see the header): a reload forgets the dismissal.
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const lastCheckRef = useRef(0);
  const applyingRef = useRef(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  const availableRef = useRef(available);
  availableRef.current = available;

  // Manifest-only re-check (no worker poke): the updatefound path.
  const checkManifest = useCallback(async () => {
    const manifest = await fetchVersionManifest();
    if (!manifest) {
      // Offline or fetch failed: keep a known-available state, do
      // not guess "up-to-date" from a failed fetch.
      if (statusRef.current !== "available") setStatus("unknown");
      return;
    }
    if (compareVersions(manifest.version, APP_VERSION) > 0) {
      setAvailable(manifest);
      setStatus("available");
    } else {
      setAvailable(null);
      setStatus("up-to-date");
    }
  }, []);

  const checkForUpdate = useCallback(
    async (force = false) => {
      if (!force && Date.now() - lastCheckRef.current < UPDATE_CHECK_DEBOUNCE_MS) {
        return;
      }
      lastCheckRef.current = Date.now();
      setChecking(true);
      try {
        // Best-effort worker update check first: it installs the new
        // worker (skipWaiting activates it) and fires updatefound.
        // A missing/broken registration never blocks the manifest.
        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            await reg?.update().catch(() => {});
          }
        } catch {
          // Ignore — the manifest below is the version signal.
        }
        await checkManifest();
      } finally {
        setChecking(false);
      }
    },
    [checkManifest],
  );

  // Launch check + return-to-foreground checks + periodic checks.
  useEffect(() => {
    void checkForUpdate(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkForUpdate();
    };
    const onFocus = () => void checkForUpdate();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => void checkForUpdate(), UPDATE_CHECK_INTERVAL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [checkForUpdate]);

  // A newly found worker means a new deploy may exist: re-fetch the
  // manifest (no reg.update() here — that would loop: update()
  // fires updatefound, which would call update() again).
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let reg: ServiceWorkerRegistration | undefined;
    let onUpdateFound: (() => void) | undefined;
    void navigator.serviceWorker.getRegistration().then((r) => {
      reg = r;
      if (!reg) return;
      onUpdateFound = () => void checkManifest();
      reg.addEventListener("updatefound", onUpdateFound);
    });
    return () => {
      if (reg && onUpdateFound) reg.removeEventListener("updatefound", onUpdateFound);
    };
  }, [checkManifest]);

  const dismiss = useCallback(() => {
    if (availableRef.current) setDismissedVersion(availableRef.current.version);
  }, []);

  const doApply = useCallback(async () => {
    if (applyingRef.current) return;
    applyingRef.current = true;
    try {
      // Tell a still-waiting worker to activate now; with
      // skipWaiting it is usually already active, so this is a
      // no-op. Navigations are network-first, so the reload below
      // fetches the newest HTML regardless.
      try {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg?.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
            await Promise.race([
              new Promise<void>((resolve) => {
                const onChange = () => {
                  navigator.serviceWorker.removeEventListener("controllerchange", onChange);
                  resolve();
                };
                navigator.serviceWorker.addEventListener("controllerchange", onChange);
              }),
              new Promise<void>((resolve) =>
                window.setTimeout(resolve, UPDATE_APPLY_TIMEOUT_MS),
              ),
            ]);
          }
        }
      } catch {
        // Ignore — the reload below still applies the update.
      }
    } finally {
      reloadPage();
    }
  }, []);

  const applyUpdate = useCallback(() => {
    // A modal may hold unsaved input: warn first, never reload
    // silently over an open form.
    if (hasOpenModal()) {
      setConfirmOpen(true);
      return;
    }
    void doApply();
  }, [doApply]);

  const showBanner =
    status === "available" &&
    available !== null &&
    available.version !== dismissedVersion;

  return (
    <AppUpdateContext.Provider
      value={{
        currentVersion: APP_VERSION,
        status,
        availableVersion: available?.version ?? null,
        notes: available?.notes ?? "",
        showBanner,
        checking,
        checkForUpdate,
        dismiss,
        applyUpdate,
      }}
    >
      {children}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Perbarui sekarang?"
        variant="centered"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Ada jendela yang masih terbuka — isian yang belum disimpan akan hilang
          kalau aplikasi dimuat ulang ke versi baru.
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setConfirmOpen(false);
              void doApply();
            }}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Perbarui
          </button>
          <button
            type="button"
            onClick={() => setConfirmOpen(false)}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-cream px-4 py-2 text-sm font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
        </div>
      </Modal>
    </AppUpdateContext.Provider>
  );
}

"use client";

import { useEffect } from "react";
import { withBasePath } from "@/lib/basePath";

// Registers the PWA service worker in production only. The worker
// caches the static export for offline use; Dexie data is untouched
// by it. Registration is relative to the configured base path, so
// the same build registers /jastip/sw.js on Pages and /sw.js at a
// domain root. A failed registration (e.g. an older browser) never
// breaks the app — it only logs.
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(withBasePath("/sw.js"))
      .catch((err) => console.warn("Service worker tidak terdaftar:", err));
  }, []);

  return null;
}

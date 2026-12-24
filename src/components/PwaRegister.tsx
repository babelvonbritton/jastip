"use client";

import { useEffect } from "react";
import { withBasePath } from "@/lib/basePath";

export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(withBasePath("/sw.js"))
      .catch((err) => console.warn("Service worker tidak terdaftar:", err));
    void navigator.storage?.persist?.().catch(() => false);
  }, []);

  return null;
}

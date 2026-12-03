"use client";

import { useEffect, useState } from "react";

// Renders toasts fired through the toast() bus, in a polite live
// region. Sits above the floating nav pill.
export default function ToastHost() {
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);

  useEffect(() => {
    let nextId = 1;
    const onToast = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (!message) return;
      const id = nextId++;
      setToasts((current) => [...current.slice(-2), { id, message }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
      }, 3000);
    };
    window.addEventListener("jastip:toast", onToast);
    return () => window.removeEventListener("jastip:toast", onToast);
  }, []);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+88px)] z-[600] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="max-w-full rounded-full bg-ink px-4 py-2 text-sm font-medium text-white shadow-lg animate-screen-enter dark:bg-cream dark:text-ink"
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

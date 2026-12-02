"use client";

import { useEffect, useState } from "react";
import { createJastipDatabase } from "@/lib/db";
import { DexieOrderRepository } from "@/lib/db/repositories";

type Status =
  | { kind: "loading" }
  | { kind: "ready"; orders: number }
  | { kind: "error"; message: string };

// Reads the local IndexedDB once to prove the database opens in this browser.
export default function DbStatus() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const orders = new DexieOrderRepository(createJastipDatabase());
    orders
      .count()
      .then((count) => {
        if (!cancelled) setStatus({ kind: "ready", orders: count });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setStatus({
            kind: "error",
            message: err instanceof Error ? err.message : "Database tidak bisa dibuka.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status.kind === "loading") {
    return <p className="text-muted">Memeriksa database…</p>;
  }

  if (status.kind === "error") {
    return (
      <p role="alert" className="text-maroon">
        Database tidak bisa dibuka: {status.message} Coba muat ulang halaman ini.
      </p>
    );
  }

  return (
    <p>
      <span aria-hidden="true" className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-accent" />
      Database siap.{" "}
      {status.orders === 0
        ? "Belum ada pesanan tersimpan di browser ini."
        : `${status.orders} pesanan tersimpan di browser ini.`}
    </p>
  );
}

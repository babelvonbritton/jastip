"use client";

import { useEffect, useState } from "react";
import { createJastipDatabase } from "@/lib/db";
import { DexieMetaRepository } from "@/lib/db/repositories";

type Status =
  | { kind: "loading" }
  | { kind: "ready"; lastBackupAt: string | null }
  | { kind: "error" };

// Sticky backup bar content: the last backup timestamp, or the honest
// "never backed up" state on a fresh database.
export default function BackupStatus() {
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const meta = new DexieMetaRepository(createJastipDatabase());
    meta
      .lastBackupAt()
      .then((lastBackupAt) => {
        if (!cancelled) setStatus({ kind: "ready", lastBackupAt });
      })
      .catch(() => {
        if (!cancelled) setStatus({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status.kind === "loading") {
    return <span className="text-muted">Memeriksa backup…</span>;
  }

  if (status.kind === "error") {
    return <span className="text-muted">Status backup tidak tersedia</span>;
  }

  if (status.lastBackupAt === null) {
    return <span>Belum pernah backup</span>;
  }

  return (
    <span>
      Backup terakhir:{" "}
      {new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(status.lastBackupAt))}
    </span>
  );
}

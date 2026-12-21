"use client";

import { useSyncState } from "./useSyncState";

export function useReadOnly(): boolean {
  const syncState = useSyncState();
  return syncState.account?.role === "read_only" && syncState.phase !== "off";
}

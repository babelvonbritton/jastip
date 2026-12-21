"use client";

import { useSyncState } from "./useSyncState";

// True while a read-only account is signed in with sync on: the UI
// hides mutation affordances, the store and server still enforce.
export function useReadOnly(): boolean {
  const syncState = useSyncState();
  return syncState.account?.role === "read_only" && syncState.phase !== "off";
}

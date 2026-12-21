"use client";

import { useEffect, useState } from "react";
import { syncEngine } from "./engine";
import type { SyncState } from "./types";

// Subscribes a component to the sync engine state.
export function useSyncState(): SyncState {
  const [state, setState] = useState<SyncState>(() => syncEngine.getState());
  useEffect(() => syncEngine.subscribe(setState), []);
  return state;
}

import { describe, expect, it } from "vitest";
import { sessionBannerKind } from "@/components/SessionBanner";
import { INITIAL_SYNC_STATE, type SyncState } from "@/lib/sync/types";

const NOW = Date.parse("2026-12-30T00:00:00.000Z");
const account = {
  email: "owner@example.com",
  role: "full_access" as const,
  displayName: null,
  chipName: null,
  avatarUrl: null,
};

function state(patch: Partial<SyncState>): SyncState {
  return { ...INITIAL_SYNC_STATE, everSynced: true, ...patch };
}

describe("sessionBannerKind", () => {
  it("shows expired banner only after a device has synced", () => {
    expect(sessionBannerKind(state({ phase: "needs-login" }), NOW)).toBe(
      "expired",
    );
    expect(
      sessionBannerKind(
        { ...INITIAL_SYNC_STATE, phase: "needs-login" },
        NOW,
      ),
    ).toBeNull();
  });

  it("warns within seven days of the absolute expiry", () => {
    const soon = new Date(NOW + 3 * 24 * 3600_000).toISOString();
    const later = new Date(NOW + 30 * 24 * 3600_000).toISOString();
    expect(
      sessionBannerKind(
        state({ phase: "on", account, sessionAbsoluteExpiresAt: soon }),
        NOW,
      ),
    ).toBe("warning");
    expect(
      sessionBannerKind(
        state({ phase: "on", account, sessionAbsoluteExpiresAt: later }),
        NOW,
      ),
    ).toBeNull();
  });
});

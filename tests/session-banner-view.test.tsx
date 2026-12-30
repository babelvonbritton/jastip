// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INITIAL_SYNC_STATE, type SyncState } from "@/lib/sync/types";

const syncMock = vi.hoisted(() => ({
  state: null as unknown as SyncState,
  login: vi.fn(),
}));

vi.mock("@/lib/sync/useSyncState", () => ({
  useSyncState: () => syncMock.state,
}));
vi.mock("@/lib/sync/engine", () => ({
  syncEngine: { login: syncMock.login },
}));

import SessionBanner from "@/components/SessionBanner";

afterEach(() => {
  cleanup();
  localStorage.clear();
  syncMock.login.mockClear();
});

function setState(patch: Partial<SyncState>) {
  syncMock.state = { ...INITIAL_SYNC_STATE, everSynced: true, ...patch };
}

describe("SessionBanner compact bar", () => {
  it("expired: one bar, marquee caption with queue count, one-click login, no dismiss", () => {
    setState({ phase: "needs-login", queueCount: 3 });
    render(<SessionBanner />);
    const banner = screen.getByTestId("session-banner");
    expect(banner.className).toContain("min-h-[54px]");
    expect(banner.textContent).toContain("Sesi berakhir, perlu login ulang");
    expect(banner.textContent).toContain(
      "3 perubahan tertahan akan terkirim setelah login",
    );
    expect(banner.querySelectorAll(".sb-track").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Nanti")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Login ulang" }));
    expect(syncMock.login).toHaveBeenCalledTimes(1);
  });

  it("warning: dismiss hides it for the day", () => {
    setState({
      phase: "on",
      account: {
        email: "owner@example.com",
        role: "full_access",
        displayName: null,
        chipName: null,
        avatarUrl: null,
      },
      sessionAbsoluteExpiresAt: new Date(
        Date.now() + 3 * 24 * 3600_000,
      ).toISOString(),
    });
    render(<SessionBanner />);
    expect(screen.getByTestId("session-banner").textContent).toContain(
      "Sesi segera berakhir",
    );
    fireEvent.click(screen.getByLabelText("Nanti"));
    expect(screen.queryByTestId("session-banner")).toBeNull();
  });

  it("hidden before first sync", () => {
    syncMock.state = { ...INITIAL_SYNC_STATE, phase: "needs-login" };
    render(<SessionBanner />);
    expect(screen.queryByTestId("session-banner")).toBeNull();
  });
});

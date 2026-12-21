// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import AppUpdateProvider, { useAppUpdate } from "@/components/AppUpdateProvider";
import UpdateBanner from "@/components/UpdateBanner";

const { mockReloadPage } = vi.hoisted(() => ({ mockReloadPage: vi.fn() }));
vi.mock("@/lib/updates", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/updates")>();
  return { ...orig, reloadPage: mockReloadPage };
});

function Harness() {
  const u = useAppUpdate();
  return (
    <div>
      <span data-testid="status">{u.status}</span>
      <span data-testid="avail">{u.availableVersion ?? "-"}</span>
      <span data-testid="notes">{u.notes}</span>
      {u.showBanner ? <UpdateBanner /> : null}
      <button type="button" onClick={u.dismiss}>
        dismiss
      </button>
      <button type="button" onClick={() => void u.applyUpdate()}>
        apply
      </button>
      <button type="button" onClick={() => void u.checkForUpdate(true)}>
        recheck
      </button>
    </div>
  );
}

function mockManifest(manifest: unknown) {
  return vi.fn().mockImplementation(async () => {
    if (manifest === null) throw new Error("offline");
    return { ok: true, json: async () => manifest };
  });
}

describe("AppUpdateProvider", () => {
  beforeEach(() => {
    mockReloadPage.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("shows the banner for a newer manifest, dismiss hides it but the Settings entry keeps the version", async () => {
    vi.stubGlobal(
      "fetch",
      mockManifest({ version: "1.6.13", notes: "Catatan tes." }),
    );
    render(
      <AppUpdateProvider>
        <Harness />
      </AppUpdateProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("available"));
    expect(screen.getByTestId("avail").textContent).toBe("1.6.13");
    expect(screen.getByTestId("notes").textContent).toBe("Catatan tes.");
    const banner = screen.getByTestId("update-banner");
    expect(banner.textContent).toContain("Pembaruan tersedia — v1.6.13");
    expect(banner.textContent).toContain("Catatan tes.");
    await act(async () => {
      screen.getByRole("button", { name: "dismiss" }).click();
    });
    expect(screen.queryByTestId("update-banner")).toBeNull();
    expect(screen.getByTestId("avail").textContent).toBe("1.6.13");
    expect(screen.getByTestId("status").textContent).toBe("available");
  });

  it("stays up-to-date when the manifest matches the running version", async () => {
    vi.stubGlobal("fetch", mockManifest({ version: "1.6.12", notes: "" }));
    render(
      <AppUpdateProvider>
        <Harness />
      </AppUpdateProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("up-to-date"));
    expect(screen.queryByTestId("update-banner")).toBeNull();
  });

  it("stays unknown (no banner) when the manifest cannot be fetched", async () => {
    vi.stubGlobal("fetch", mockManifest(null));
    render(
      <AppUpdateProvider>
        <Harness />
      </AppUpdateProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("unknown"));
    expect(screen.queryByTestId("update-banner")).toBeNull();
  });

  it("apply reloads when no modal is open", async () => {
    vi.stubGlobal(
      "fetch",
      mockManifest({ version: "1.6.13", notes: "" }),
    );
    render(
      <AppUpdateProvider>
        <Harness />
      </AppUpdateProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("available"));
    await act(async () => {
      screen.getByRole("button", { name: "apply" }).click();
    });
    expect(mockReloadPage).toHaveBeenCalledTimes(1);
  });

  it("apply warns first when a modal is open, and only reloads after Perbarui", async () => {
    vi.stubGlobal(
      "fetch",
      mockManifest({ version: "1.6.13", notes: "" }),
    );
    const dlg = document.createElement("dialog");
    dlg.setAttribute("open", "");
    document.body.appendChild(dlg);
    render(
      <AppUpdateProvider>
        <Harness />
      </AppUpdateProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("available"));
    await act(async () => {
      screen.getByRole("button", { name: "apply" }).click();
    });
    expect(mockReloadPage).not.toHaveBeenCalled();
    // The confirm opened as a second dialog over the form modal.
    expect(document.querySelectorAll("dialog[open]").length).toBe(2);
    const confirm = screen.getByText("Perbarui sekarang?").closest("dialog");
    expect(confirm).not.toBeNull();
    await act(async () => {
      within(confirm as HTMLElement).getByRole("button", { name: "Batal" }).click();
    });
    await waitFor(() =>
      expect(document.querySelectorAll("dialog[open]").length).toBe(1),
    );
    expect(mockReloadPage).not.toHaveBeenCalled();
    expect(dlg.getAttribute("open")).not.toBeNull();
    await act(async () => {
      screen.getByRole("button", { name: "apply" }).click();
    });
    await waitFor(() =>
      expect(document.querySelectorAll("dialog[open]").length).toBe(2),
    );
    const confirm2 = screen.getByText("Perbarui sekarang?").closest("dialog");
    await act(async () => {
      within(confirm2 as HTMLElement)
        .getByRole("button", { name: /^Perbarui$/ })
        .click();
    });
    expect(mockReloadPage).toHaveBeenCalledTimes(1);
  });
});

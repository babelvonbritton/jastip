import { describe, expect, it } from "vitest";
import { deviceLabel } from "../src/activity";
import { item, jsonOf, makeHarness } from "./helpers";

const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";

describe("access activity", () => {
  it("records last-seen with a coarse device label and audits entry", async () => {
    const h = await makeHarness();
    const cookie = await h.seedSession("helper@example.com", "full_access");
    const res = await h.call("POST", "/api/activity", {
      cookie,
      body: { device_id: "device-1" },
      userAgent: ANDROID_CHROME,
    });
    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toMatchObject({ ok: true, audited: true });
    const devices = await h.sql.query(
      "SELECT email, label, last_seen_at FROM devices WHERE device_id = 'device-1'",
    );
    expect(devices).toEqual([
      {
        email: "helper@example.com",
        label: "Chrome · Android",
        last_seen_at: expect.anything(),
      },
    ]);
    const audit = await h.sql.query(
      "SELECT actor_email, action, detail FROM audit_log",
    );
    expect(audit).toEqual([
      {
        actor_email: "helper@example.com",
        action: "masuk",
        detail: { device_label: "Chrome · Android" },
      },
    ]);
  });

  it("audits at most once per account per hour, last-seen always updates", async () => {
    const h = await makeHarness();
    const cookie = await h.seedSession("helper@example.com", "full_access");
    const ping = (device: string) =>
      h.call("POST", "/api/activity", { cookie, body: { device_id: device } });
    expect((await jsonOf(await ping("device-1"))).audited).toBe(true);
    h.setNow(new Date("2026-12-21T00:30:00.000Z"));
    expect((await jsonOf(await ping("device-2"))).audited).toBe(false);
    const seen = await h.sql.query<{ device_id: string; last_seen_at: string }>(
      "SELECT device_id, last_seen_at FROM devices ORDER BY device_id",
    );
    expect(seen.map((d) => d.device_id)).toEqual(["device-1", "device-2"]);
    expect(new Date(seen[1].last_seen_at).toISOString()).toBe(
      "2026-12-21T00:30:00.000Z",
    );
    h.setNow(new Date("2026-12-21T01:01:00.000Z"));
    expect((await jsonOf(await ping("device-1"))).audited).toBe(true);
    const audit = await h.sql.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_log WHERE action = 'masuk'",
    );
    expect(audit[0].n).toBe(2);
  });

  it("read-only may ping but gains no mutation rights", async () => {
    const h = await makeHarness();
    const cookie = await h.seedSession("viewer@example.com", "read_only");
    const res = await h.call("POST", "/api/activity", {
      cookie,
      body: { device_id: "device-v" },
    });
    expect(res.status).toBe(200);
    expect((await h.push(cookie, "device-v", 1, [item()])).status).toBe(403);
  });

  it("rejects unauthenticated and malformed pings", async () => {
    const h = await makeHarness();
    const cookie = await h.seedSession("helper@example.com", "full_access");
    expect(
      (await h.call("POST", "/api/activity", { body: { device_id: "d" } })).status,
    ).toBe(401);
    expect(
      (await h.call("POST", "/api/activity", { cookie, body: {} })).status,
    ).toBe(400);
    expect(
      (
        await h.call("POST", "/api/activity", {
          cookie,
          body: { device_id: "x".repeat(129) },
        })
      ).status,
    ).toBe(400);
  });

  it("last-active shows in the super-admin account list only", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    const helper = await h.seedSession("helper@example.com", "full_access");
    await h.call("POST", "/api/activity", {
      cookie: helper,
      body: { device_id: "device-1" },
      userAgent: ANDROID_CHROME,
    });
    expect(
      (await h.call("GET", "/api/admin/accounts", { cookie: helper })).status,
    ).toBe(403);
    const res = await h.call("GET", "/api/admin/accounts", { cookie: admin });
    const { accounts } = (await jsonOf(res)) as {
      accounts: Record<string, unknown>[];
    };
    const row = accounts.find((a) => a.email === "helper@example.com")!;
    expect(row.last_active_label).toBe("Chrome · Android");
    expect(new Date(String(row.last_active_at)).toISOString()).toBe(
      "2026-12-21T00:00:00.000Z",
    );
    const seeded = accounts.find((a) => a.email === "owner@example.com")!;
    expect(seeded.last_active_at).toBeNull();
  });

  it("device label stays coarse", () => {
    expect(deviceLabel(ANDROID_CHROME)).toBe("Chrome · Android");
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari · iOS");
    expect(deviceLabel(null)).toBe("Browser");
    expect(deviceLabel("curl/8.0")).toBe("Browser");
  });
});

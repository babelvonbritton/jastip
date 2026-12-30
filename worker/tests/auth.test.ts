import { describe, expect, it } from "vitest";
import { makeHarness, jsonOf } from "./helpers";

describe("config flag", () => {
  it("reports disabled without secrets and blocks other routes", async () => {
    const h = await makeHarness({ SYNC_ENABLED: "false" });
    const cfg = await h.call("GET", "/api/config");
    expect(cfg.status).toBe(200);
    expect(await jsonOf(cfg)).toEqual({ enabled: false, version: 1 });
    const push = await h.call("POST", "/api/sync/push", { body: {} });
    expect(push.status).toBe(503);
  });

  it("reports disabled when a required secret is missing", async () => {
    const h = await makeHarness({ GOOGLE_CLIENT_SECRET: "" });
    const cfg = await h.call("GET", "/api/config");
    expect((await jsonOf(cfg)).enabled).toBe(false);
  });

  it("reports enabled when flag and secrets are present", async () => {
    const h = await makeHarness();
    const cfg = await h.call("GET", "/api/config");
    expect((await jsonOf(cfg)).enabled).toBe(true);
  });
});

describe("google oauth + allowlist", () => {
  it("logs in a super admin and serves /api/auth/me", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const me = await h.call("GET", "/api/auth/me", { cookie });
    expect(me.status).toBe(200);
    const body = await jsonOf(me);
    expect(body.email).toBe("owner@example.com");
    expect(body.role).toBe("super_admin");
    const absolute = Date.parse(String(body.session_absolute_expires_at));
    expect(absolute).toBeGreaterThan(Date.parse("2026-12-21T00:00:00.000Z") + 89 * 24 * 3600_000);
    expect(absolute).toBeLessThan(Date.parse("2026-12-21T00:00:00.000Z") + 91 * 24 * 3600_000);
  });

  it("rejects a Google account that is not allowlisted", async () => {
    const h = await makeHarness();
    const start = await h.call("GET", "/api/auth/login");
    const oauthCookie = (start.headers.get("set-cookie") ?? "").split(";")[0];
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const cb = await h.call(
      "GET",
      `/api/auth/callback?code=${encodeURIComponent("stranger@example.com")}&state=${state}`,
      { cookie: oauthCookie },
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.get("location")).toContain("sync_error=not_allowlisted");
  });

  it("carries the Google sub-reason when token exchange fails", async () => {
    const h = await makeHarness();
    const start = await h.call("GET", "/api/auth/login");
    const oauthCookie = (start.headers.get("set-cookie") ?? "").split(";")[0];
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const cb = await h.call(
      "GET",
      `/api/auth/callback?code=${encodeURIComponent("fail:invalid_client")}&state=${state}`,
      { cookie: oauthCookie },
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.get("location")).toContain("sync_error=google_auth_failed");
    expect(cb.headers.get("location")).toContain(
      "sync_detail=exchange%3Atoken_exchange_failed%3Ainvalid_client",
    );
  });

  it("lets a pre-added account log in with its assigned role", async () => {
    const h = await makeHarness();
    const admin = await h.login("support@example.com");
    const add = await h.call("POST", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "helper@example.com", role: "read_only" },
    });
    expect(add.status).toBe(201);
    const cookie = await h.login("helper@example.com");
    const me = await h.call("GET", "/api/auth/me", { cookie });
    expect((await jsonOf(me)).role).toBe("read_only");
  });

  it("requires the CSRF header on mutations", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const res = await h.call("POST", "/api/auth/logout", { cookie, csrf: false });
    expect(res.status).toBe(403);
  });
});

describe("sessions", () => {
  it("revokes immediately on logout", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    expect((await h.call("GET", "/api/auth/me", { cookie })).status).toBe(200);
    await h.call("POST", "/api/auth/logout", { cookie });
    expect((await h.call("GET", "/api/auth/me", { cookie })).status).toBe(401);
  });

  it("expires after the sliding window and caps at the absolute limit", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    h.setNow(new Date("2027-01-25T00:00:00.000Z"));
    expect((await h.call("GET", "/api/auth/me", { cookie })).status).toBe(401);
  });

  it("slides expiry while active but never past 90 days", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    for (const day of ["2027-01-10", "2027-02-05", "2027-03-01", "2027-03-20"]) {
      h.setNow(new Date(`${day}T00:00:00.000Z`));
      expect((await h.call("GET", "/api/auth/me", { cookie })).status).toBe(200);
    }
    h.setNow(new Date("2027-03-22T00:00:00.000Z"));
    expect((await h.call("GET", "/api/auth/me", { cookie })).status).toBe(401);
  });
});

describe("user prefs", () => {
  it("round-trips own prefs and starts empty", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const empty = await jsonOf(await h.call("GET", "/api/prefs", { cookie }));
    expect(empty.prefs).toBeNull();
    const put = await h.call("PUT", "/api/prefs", {
      cookie,
      body: { prefs: { darkMode: true, halamanAwal: "beranda" } },
    });
    expect(put.status).toBe(200);
    const got = await jsonOf(await h.call("GET", "/api/prefs", { cookie }));
    expect(got.prefs).toEqual({ darkMode: true, halamanAwal: "beranda" });
  });

  it("lets read-only write own prefs but never another account's", async () => {
    const h = await makeHarness();
    const admin = await h.login("support@example.com");
    await h.call("POST", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "helper@example.com", role: "read_only" },
    });
    const helper = await h.login("helper@example.com");
    const put = await h.call("PUT", "/api/prefs", {
      cookie: helper,
      body: { prefs: { darkMode: true }, email: "support@example.com" },
    });
    expect(put.status).toBe(200);
    const mine = await jsonOf(await h.call("GET", "/api/prefs", { cookie: helper }));
    expect(mine.prefs).toEqual({ darkMode: true });
    const theirs = await jsonOf(await h.call("GET", "/api/prefs", { cookie: admin }));
    expect(theirs.prefs).toBeNull();
  });

  it("rejects a non-object prefs payload", async () => {
    const h = await makeHarness();
    const cookie = await h.login("owner@example.com");
    const put = await h.call("PUT", "/api/prefs", {
      cookie,
      body: { prefs: "dark" },
    });
    expect(put.status).toBe(400);
  });
});

describe("structured error responses", () => {
  it("a throwing database still answers JSON with a stable code", async () => {
    const { createApp } = await import("../src/app");
    const { testEnv } = await import("./helpers");
    const app = createApp({
      env: testEnv(),
      sql: {
        async query() {
          throw new Error("connection refused");
        },
        async transaction() {
          throw new Error("connection refused");
        },
      },
    });
    const res = await app.fetch(
      new Request("https://byshu.example/api/auth/me", {
        headers: { cookie: "byshu_session=whatever" },
      }),
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "internal_error" });
  });
});

describe("super admin env allowlist", () => {
  it("demotes a stored super_admin outside the env list to full access", async () => {
    const h = await makeHarness();
    const demoted = await h.seedSession("former@example.com", "super_admin");
    const me = await h.call("GET", "/api/auth/me", { cookie: demoted });
    expect(me.status).toBe(200);
    expect((await jsonOf(me)).role).toBe("full_access");
    const adminRoute = await h.call("GET", "/api/admin/accounts", { cookie: demoted });
    expect(adminRoute.status).toBe(403);
    expect((await jsonOf(adminRoute)).error).toBe("super_admin_only");
    const epoch = await h.call("POST", "/api/sync/epoch", {
      cookie: demoted,
      body: {},
    });
    expect(epoch.status).toBe(403);
    const admin = await h.seedSession("owner@example.com", "super_admin");
    const list = await jsonOf(await h.call("GET", "/api/admin/accounts", { cookie: admin }));
    const former = list.accounts.find(
      (a: Record<string, unknown>) => a.email === "former@example.com",
    );
    expect(former.role).toBe("full_access");
  });
});

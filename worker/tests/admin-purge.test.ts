import { describe, expect, it } from "vitest";
import { item, makeHarness, jsonOf } from "./helpers";

describe("account management", () => {
  it("role change takes effect on the next request", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    const helper = await h.seedSession("helper@example.com", "full_access");
    expect((await h.push(helper, "device-h", 1, [item()])).status).toBe(200);
    const patch = await h.call("PATCH", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "helper@example.com", role: "read_only" },
    });
    expect(patch.status).toBe(200);
    expect((await h.push(helper, "device-h", 1, [item({ id: 2 })])).status).toBe(403);
    const me = await h.call("GET", "/api/auth/me", { cookie: helper });
    expect((await jsonOf(me)).role).toBe("read_only");
  });

  it("removing an account revokes its sessions immediately", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    const helper = await h.seedSession("helper@example.com", "full_access");
    expect((await h.call("GET", "/api/auth/me", { cookie: helper })).status).toBe(200);
    const del = await h.call("DELETE", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "helper@example.com" },
    });
    expect(del.status).toBe(200);
    expect((await h.call("GET", "/api/auth/me", { cookie: helper })).status).toBe(401);
  });

  it("super admins seeded by env cannot be demoted or removed", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    await h.seedSession("owner@example.com", "super_admin");
    const patch = await h.call("PATCH", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "owner@example.com", role: "read_only" },
    });
    expect(patch.status).toBe(409);
    const del = await h.call("DELETE", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "owner@example.com" },
    });
    expect(del.status).toBe(409);
  });

  it("non-super-admins cannot manage accounts; changes are audited", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    const helper = await h.seedSession("helper@example.com", "full_access");
    const forbidden = await h.call("GET", "/api/admin/accounts", { cookie: helper });
    expect(forbidden.status).toBe(403);
    await h.call("POST", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "second@example.com", role: "full_access" },
    });
    const audit = await h.sql.query<{ action: string; target_email: string }>(
      "SELECT action, target_email FROM audit_log",
    );
    expect(audit).toEqual([{ action: "account_add", target_email: "second@example.com" }]);
  });
});

describe("purge retention", () => {
  it("purges trash payload at 7d, stub at 90d, conflicts at 30d, keeps the rest", async () => {
    const h = await makeHarness();
    const a = await h.seedSession("owner@example.com", "super_admin");
    await h.push(a, "device-a", 1, [
      item({ id: 1, updated_at: "2026-12-21T01:00:00.000Z", deleted: true, payload: { id: 1 } }),
      item({ id: 2, updated_at: "2026-12-21T01:00:00.000Z", payload: { id: 2 } }),
    ]);
    await h.sql.query(
      `INSERT INTO conflicts (kind, record_id, winning_rev, server_seq, created_at)
       VALUES ('order', 2, 1, 999, $1)`,
      ["2026-12-21T00:00:00.000Z"],
    );

    h.setNow(new Date("2026-12-27T00:00:00.000Z"));
    let result = await h.app.scheduled();
    expect(result.trashPayloadsPurged).toBe(0);
    expect(result.conflictsPurged).toBe(0);

    h.setNow(new Date("2026-12-29T00:00:00.000Z"));
    result = await h.app.scheduled();
    expect(result.trashPayloadsPurged).toBe(1);
    expect(result.tombstoneStubsPurged).toBe(0);
    const stub = await h.sql.query<{ payload: unknown; deleted: boolean }>(
      "SELECT payload, deleted FROM records WHERE kind = 'order' AND id = 1",
    );
    expect(stub[0].payload).toBeNull();
    expect(stub[0].deleted).toBe(true);

    h.setNow(new Date("2027-01-21T00:00:00.000Z"));
    result = await h.app.scheduled();
    expect(result.conflictsPurged).toBe(1);
    expect(result.tombstoneStubsPurged).toBe(0);

    h.setNow(new Date("2027-03-25T00:00:00.000Z"));
    result = await h.app.scheduled();
    expect(result.tombstoneStubsPurged).toBe(1);
    const alive = await h.sql.query("SELECT id FROM records WHERE kind = 'order' AND id = 2");
    expect(alive).toHaveLength(1);
  });

  it("purges audit entries older than 7 days, keeps newer", async () => {
    const h = await makeHarness();
    await h.sql.query(
      `INSERT INTO audit_log (actor_email, action, at) VALUES
       ('a@example.com', 'account_add', $1),
       ('a@example.com', 'account_add', $2)`,
      ["2026-12-13T00:00:00.000Z", "2026-12-20T00:00:00.000Z"],
    );
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.auditPurged).toBe(1);
    const rows = await h.sql.query("SELECT at FROM audit_log");
    expect(rows).toHaveLength(1);
  });

  it("purges oldest audit entries beyond the newest 500 within 7 days", async () => {
    const h = await makeHarness();
    await h.sql.query(
      `INSERT INTO audit_log (actor_email, action, at)
       SELECT 'a@example.com', 'account_add',
              '2026-12-20T00:00:00.000Z'::timestamptz + (g || ' minutes')::interval
         FROM generate_series(0, 509) AS g`,
    );
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.auditPurged).toBe(10);
    const rows = await h.sql.query<{ at: string }>(
      "SELECT at FROM audit_log ORDER BY at ASC, id ASC",
    );
    expect(rows).toHaveLength(500);
    expect(new Date(rows[0].at).toISOString()).toBe("2026-12-20T00:10:00.000Z");
  });

  it("purges expired sessions", async () => {
    const h = await makeHarness();
    await h.seedSession("helper@example.com", "read_only");
    h.setNow(new Date("2027-06-01T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.sessionsPurged).toBe(1);
  });
});

describe("attribution display names", () => {
  it("audit API carries name chips, preferring the Google profile name", async () => {
    const h = await makeHarness();
    const admin = await h.seedSession("support@example.com", "super_admin");
    await h.sql.query("UPDATE accounts SET display_name = 'Teknisi K.' WHERE email = 'support@example.com'");
    await h.call("POST", "/api/admin/accounts", {
      cookie: admin,
      body: { email: "helper@example.com", role: "read_only" },
    });
    const res = await h.call("GET", "/api/admin/audit", { cookie: admin });
    expect(res.status).toBe(200);
    const audit = (await jsonOf(res)).audit as Record<string, unknown>[];
    expect(audit[0].actor_name).toBe("Teknisi K.");
    expect(audit[0].actor_email).toBe("support@example.com");
    expect(audit[0].target_name).toBe("helper");
    expect(audit[0].target_email).toBe("helper@example.com");
    const helper = await h.seedSession("helper@example.com", "read_only");
    expect((await h.call("GET", "/api/admin/audit", { cookie: helper })).status).toBe(403);
  });
});

describe("editable chip names", () => {
  it("chip override wins in me, accounts, and audit; clearing restores fallback", async () => {
    const h = await makeHarness();
    const owner = await h.seedSession("owner@example.com", "super_admin");
    const patch = await h.call("PATCH", "/api/admin/accounts", {
      cookie: owner,
      body: { email: "owner@example.com", chip_name: "Admin" },
    });
    expect(patch.status).toBe(200);
    const me = await jsonOf(await h.call("GET", "/api/auth/me", { cookie: owner }));
    expect(me.chip_name).toBe("Admin");
    expect(me.display_name).toBe("Admin");
    const list = await jsonOf(
      await h.call("GET", "/api/admin/accounts", { cookie: owner }),
    );
    const row = list.accounts.find(
      (a: Record<string, unknown>) => a.email === "owner@example.com",
    );
    expect(row.chip_name).toBe("Admin");
    const audit = await jsonOf(
      await h.call("GET", "/api/admin/audit", { cookie: owner }),
    );
    const chipEntry = audit.audit.find(
      (e: Record<string, unknown>) => e.action === "account_chip",
    );
    expect(chipEntry.actor_name).toBe("Admin");
    expect(chipEntry.target_name).toBe("Admin");

    await h.call("PATCH", "/api/admin/accounts", {
      cookie: owner,
      body: { email: "owner@example.com", chip_name: "" },
    });
    const cleared = await jsonOf(
      await h.call("GET", "/api/auth/me", { cookie: owner }),
    );
    expect(cleared.chip_name).toBeNull();
    expect(cleared.display_name).toBeNull();
  });

  it("non-super-admin cannot edit chip names", async () => {
    const h = await makeHarness();
    const helper = await h.seedSession("helper@example.com", "full_access");
    const patch = await h.call("PATCH", "/api/admin/accounts", {
      cookie: helper,
      body: { email: "helper@example.com", chip_name: "Helper" },
    });
    expect(patch.status).toBe(403);
  });

  it("seeded super admin appears in the list before first login", async () => {
    const h = await makeHarness();
    const owner = await h.seedSession("owner@example.com", "super_admin");
    const list = await jsonOf(
      await h.call("GET", "/api/admin/accounts", { cookie: owner }),
    );
    const emails = list.accounts.map((a: Record<string, unknown>) => a.email);
    expect(emails).toContain("support@example.com");
  });
});

describe("orphan image gc", () => {
  const old = "2026-12-01T00:00:00.000Z";
  const young = "2026-12-20T00:00:00.000Z";

  async function seedImage(
    h: Awaited<ReturnType<typeof makeHarness>>,
    hash: string,
    status: string,
    at: string,
  ) {
    await h.sql.query(
      `INSERT INTO images (hash, object_key, bytes, status, created_at, claimed_at, confirmed_at)
       VALUES ($1,$2,10,$3,$4,$4,$5)`,
      [hash, `images/${hash}`, status, at, status === "confirmed" ? at : null],
    );
    h.objects.set(`images/${hash}`, new TextEncoder().encode("0123456789"));
  }

  it("deletes orphans past grace, keeps referenced and young pending", async () => {
    const h = await makeHarness();
    const orphan = "1".repeat(64);
    const referenced = "2".repeat(64);
    const logo = "3".repeat(64);
    const conflictRef = "4".repeat(64);
    const youngPending = "5".repeat(64);
    const oldPending = "6".repeat(64);
    await seedImage(h, orphan, "confirmed", old);
    await seedImage(h, referenced, "confirmed", old);
    await seedImage(h, logo, "confirmed", old);
    await seedImage(h, conflictRef, "confirmed", old);
    await seedImage(h, youngPending, "pending", young);
    await seedImage(h, oldPending, "pending", old);
    await h.sql.query(
      `INSERT INTO records (kind, id, rev, server_seq, updated_at, deleted, payload, epoch)
       VALUES ('order', 1, 1, 1, $1, false, $2, 1),
              ('settings', 1, 1, 2, $1, false, $3, 1)`,
      [
        old,
        JSON.stringify({ id: 1, _syncImages: { img: referenced } }),
        JSON.stringify({ logoHash: logo }),
      ],
    );
    await h.sql.query(
      `INSERT INTO conflicts (kind, record_id, losing_payload, winning_rev, server_seq, created_at)
       VALUES ('order', 2, $1, 1, 3, $2)`,
      [JSON.stringify({ id: 2, _syncImages: { img: conflictRef } }), young],
    );
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.orphanImagesDeleted).toBe(2);
    expect(result.orphanImageGcIncomplete).toBe(false);
    const rows = await h.sql.query<{ hash: string }>(
      "SELECT hash FROM images ORDER BY hash",
    );
    expect(rows.map((r) => r.hash)).toEqual([referenced, logo, conflictRef, youngPending]);
    expect(h.objects.has(`images/${orphan}`)).toBe(false);
    expect(h.objects.has(`images/${oldPending}`)).toBe(false);
    expect(h.objects.has(`images/${referenced}`)).toBe(true);
    expect(h.objects.has(`images/${youngPending}`)).toBe(true);
  });

  it("keeps the row when object deletion fails", async () => {
    const h = await makeHarness();
    const orphan = "7".repeat(64);
    await seedImage(h, orphan, "confirmed", old);
    h.objectStore.failDeletes = true;
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.orphanImagesDeleted).toBe(0);
    expect(result.orphanImageGcIncomplete).toBe(true);
    const rows = await h.sql.query("SELECT hash FROM images");
    expect(rows).toHaveLength(1);
    expect(h.objects.has(`images/${orphan}`)).toBe(true);
  });

  it("deletes nothing when storage settings are missing", async () => {
    const h = await makeHarness({ S3_BUCKET: undefined });
    const orphan = "8".repeat(64);
    await seedImage(h, orphan, "confirmed", old);
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.orphanImagesDeleted).toBe(0);
    expect(result.orphanImageGcIncomplete).toBe(true);
    expect(await h.sql.query("SELECT hash FROM images")).toHaveLength(1);
  });

  it("fails closed when the reference scan errors", async () => {
    const { collectOrphanImages } = await import("../src/images");
    const { testEnv } = await import("./helpers");
    let deletes = 0;
    await expect(
      collectOrphanImages({
        env: testEnv(),
        sql: {
          async query() {
            throw new Error("scan failed");
          },
          async transaction() {
            throw new Error("scan failed");
          },
        },
        fetchImpl: (async () => {
          deletes += 1;
          return new Response(null, { status: 204 });
        }) as typeof fetch,
        now: new Date("2026-12-21T00:00:00.000Z"),
      }),
    ).rejects.toThrow("scan failed");
    expect(deletes).toBe(0);
  });

  it("caps deletions per run", async () => {
    const h = await makeHarness();
    await h.sql.query(
      `INSERT INTO images (hash, object_key, bytes, status, created_at, claimed_at)
       SELECT lpad(to_hex(g), 64, '0'), 'images/' || lpad(to_hex(g), 64, '0'),
              10, 'confirmed', $1, $1
         FROM generate_series(1, 505) AS g`,
      [old],
    );
    h.setNow(new Date("2026-12-21T00:00:00.000Z"));
    const result = await h.app.scheduled();
    expect(result.orphanImagesDeleted).toBe(500);
    expect(await h.sql.query("SELECT hash FROM images")).toHaveLength(5);
  });
});

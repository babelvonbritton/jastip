export class SyncApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
    readonly path: string = "",
  ) {
    super(code);
    this.name = "SyncApiError";
  }
}

export function syncErrorDetail(err: unknown): string {
  if (err instanceof SyncApiError) {
    const parts = [
      err.status
        ? `HTTP ${err.status}`
        : err.code === "timeout"
          ? "timeout"
          : "tanpa koneksi",
      `server: ${err.code}`,
    ];
    if (typeof err.body.detail === "string" && /^[a-z]+:[A-Za-z_]+(:[a-z_]+)?$/.test(err.body.detail)) {
      parts.push(`sebab: ${err.body.detail}`);
    }
    if (err.path) parts.push(`endpoint: ${err.path}`);
    return parts.join(" · ");
  }
  const name = err instanceof Error ? err.name : "Error";
  return `error: ${name}`;
}

export type FetchImpl = typeof fetch;

export const API_TIMEOUT_MS = 30_000;
export const IMAGE_TIMEOUT_MS = 60_000;

// Abort signal that fires after the given budget.
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort(
      typeof DOMException === "function"
        ? new DOMException("The operation timed out.", "TimeoutError")
        : undefined,
    );
  }, ms);
  return controller.signal;
}

// Whether a rejection came from a timeout abort.
export function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

// Fetch wrapper that aborts requests exceeding the given budget.
export function withTimeout(fetchImpl: FetchImpl, ms: number): FetchImpl {
  return (input, init) =>
    fetchImpl(input, { ...init, signal: init?.signal ?? timeoutSignal(ms) });
}

async function request<T>(
  fetchImpl: FetchImpl,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method,
      credentials: "same-origin",
      headers:
        method === "GET"
          ? undefined
          : { "content-type": "application/json", "x-byshu-client": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new SyncApiError(
      0,
      isTimeoutError(err) ? "timeout" : "offline",
      {},
      path.split("?")[0],
    );
  }
  const data = (await res.json().catch((err: unknown) => {
    if (isTimeoutError(err)) {
      throw new SyncApiError(0, "timeout", {}, path.split("?")[0]);
    }
    return {};
  })) as Record<string, unknown>;
  if (!res.ok) {
    throw new SyncApiError(
      res.status,
      typeof data.error === "string" ? data.error : `http_${res.status}`,
      data,
      path.split("?")[0],
    );
  }
  return data as T;
}

export interface PushItemWire {
  client_mutation_id: string;
  kind: string;
  id: number;
  base_rev: number;
  updated_at: string;
  deleted?: boolean;
  payload: Record<string, unknown> | null;
}

export interface PushResultWire {
  client_mutation_id: string;
  kind: string;
  id: number;
  status: "applied" | "conflict_won" | "conflict_lost" | "duplicate";
  rev: number;
  server_seq: number;
  conflict_id?: number;
}

export interface PullPageWire {
  epoch: number;
  records: Record<string, unknown>[];
  conflicts: Record<string, unknown>[];
  next_cursor: number;
  has_more: boolean;
}

export interface AccountWire {
  email: string;
  role: string;
  display_name: string | null;
  chip_name: string | null;
  avatar_url: string | null;
  added_by: string | null;
  created_at: string;
  last_login_at: string | null;
  last_active_at: string | null;
  last_active_label: string | null;
}

export interface UsageWire {
  db_bytes: number | null;
  image_bytes: number | null;
  image_count: number;
  image_unknown_bytes: number;
  records: { kind: string; live: number; tombstone: number }[];
  conflicts: { total: number; unresolved: number };
  fetched_at: string;
}

export interface AuditWire {
  id: number;
  at: string;
  action: string;
  detail: Record<string, unknown>;
  actor_name: string | null;
  actor_email: string | null;
  target_name: string | null;
  target_email: string | null;
}

export function createSyncApi(
  rawFetch: FetchImpl = (input, init) => fetch(input, init),
  timeoutMs: number = API_TIMEOUT_MS,
) {
  const fetchImpl = withTimeout(
    (input, init) => rawFetch(input, init),
    timeoutMs,
  );
  return {
    config: () =>
      request<{ enabled: boolean; version: number }>(fetchImpl, "GET", "/api/config"),
    me: () =>
      request<{
        email: string;
        role: string;
        display_name: string | null;
        chip_name: string | null;
        avatar_url: string | null;
        session_absolute_expires_at?: string | null;
      }>(fetchImpl, "GET", "/api/auth/me"),
    logout: () => request<{ ok: boolean }>(fetchImpl, "POST", "/api/auth/logout", {}),
    push: (deviceId: string, epoch: number, items: PushItemWire[]) =>
      request<{ epoch: number; results: PushResultWire[] }>(
        fetchImpl,
        "POST",
        "/api/sync/push",
        { device_id: deviceId, epoch, items },
      ),
    pull: (since: number, limit = 500) =>
      request<PullPageWire>(
        fetchImpl,
        "GET",
        `/api/sync/pull?since=${since}&limit=${limit}`,
      ),
    serverSettings: () =>
      request<{ record: Record<string, unknown> | null }>(
        fetchImpl,
        "GET",
        "/api/sync/settings",
      ),
    bumpEpoch: () =>
      request<{ epoch: number }>(fetchImpl, "POST", "/api/sync/epoch", {}),
    idBlock: (kind: string, deviceId: string) =>
      request<{ kind: string; range_start: number; range_end: number }>(
        fetchImpl,
        "POST",
        "/api/sync/id-blocks",
        { kind, device_id: deviceId },
      ),
    presignUpload: (hash: string, bytes: number) =>
      request<{ exists: boolean; upload_url?: string }>(
        fetchImpl,
        "POST",
        "/api/images/presign",
        { hash, bytes },
      ),
    confirmImage: (hash: string) =>
      request<{ confirmed: boolean; exists: boolean }>(
        fetchImpl,
        "POST",
        `/api/images/${hash}/confirm`,
        {},
      ),
    imageUrl: (hash: string) =>
      request<{ download_url: string }>(
        fetchImpl,
        "GET",
        `/api/images/${hash}/url`,
      ),
    getPrefs: () =>
      request<{ prefs: Record<string, unknown> | null; updated_at: string | null }>(
        fetchImpl,
        "GET",
        "/api/prefs",
      ),
    putPrefs: (prefs: Record<string, unknown>) =>
      request<{ ok: boolean; updated_at: string }>(fetchImpl, "PUT", "/api/prefs", {
        prefs,
      }),
    resolveConflict: (id: number, action: "apply" | "dismiss") =>
      request<{ ok: boolean }>(
        fetchImpl,
        "POST",
        `/api/conflicts/${id}/resolve`,
        { action },
      ),
    listAccounts: () =>
      request<{ accounts: AccountWire[] }>(fetchImpl, "GET", "/api/admin/accounts"),
    addAccount: (email: string, role: string) =>
      request<{ email: string; role: string }>(
        fetchImpl,
        "POST",
        "/api/admin/accounts",
        { email, role },
      ),
    setAccountRole: (email: string, role: string) =>
      request<{ email: string; role: string }>(
        fetchImpl,
        "PATCH",
        "/api/admin/accounts",
        { email, role },
      ),
    setChipName: (email: string, chipName: string) =>
      request<{ email: string; chip_name: string | null }>(
        fetchImpl,
        "PATCH",
        "/api/admin/accounts",
        { email, chip_name: chipName },
      ),
    removeAccount: (email: string) =>
      request<{ ok: boolean }>(fetchImpl, "DELETE", "/api/admin/accounts", { email }),
    audit: () => request<{ audit: AuditWire[] }>(fetchImpl, "GET", "/api/admin/audit"),
    usage: () => request<UsageWire>(fetchImpl, "GET", "/api/usage"),
    activity: (deviceId: string) =>
      request<{ ok: boolean; last_seen_at: string; audited: boolean }>(
        fetchImpl,
        "POST",
        "/api/activity",
        { device_id: deviceId },
      ),
  };
}

export type SyncApi = ReturnType<typeof createSyncApi>;

export function syncErrorMessage(err: unknown, refCode?: string): string {
  const ref = refCode ? ` (${refCode})` : "";
  if (err instanceof SyncApiError) {
    switch (err.code) {
      case "offline":
        return `Tidak ada koneksi internet. Coba lagi saat online.${ref}`;
      case "timeout":
        return `Koneksi terlalu lama (timeout). Coba lagi saat koneksi stabil.${ref}`;
      case "pending_epoch":
        return `Penggantian data cloud menunggu koneksi. Data lama tidak ditarik kembali.${ref}`;
      case "sync_disabled":
        return `Sinkronisasi cloud belum diaktifkan di server.${ref}`;
      case "not_allowlisted":
        return `Akun Google ini tidak terdaftar untuk toko ini.${ref}`;
      case "unauthorized":
        return `Sesi berakhir. Masuk lagi untuk melanjutkan sinkronisasi.${ref}`;
      case "super_admin_only":
        return `Penggantian data cloud hanya bisa dilakukan akun super admin. Masuk dengan akun super admin di perangkat ini.${ref}`;
      case "read_only":
        return `Akun hanya lihat tidak bisa mengirim perubahan.${ref}`;
      case "google_auth_failed":
        return `Masuk dengan Google gagal. Coba lagi.${ref}`;
      default:
        return `Sinkronisasi gagal (HTTP ${err.status} · ${err.code}). Detail tersimpan di Log Error.${ref}`;
    }
  }
  const name = err instanceof Error ? err.name : "Error";
  return `Sinkronisasi gagal (${name}). Detail tersimpan di Log Error.${ref}`;
}

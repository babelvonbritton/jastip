// Thin client for the sync Worker API. Same-origin /api/*, session
// cookie first-party, CSRF header on every mutation. Errors carry
// the server code so the switch UI can render the exact reason.

export class SyncApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export type FetchImpl = typeof fetch;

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
  } catch {
    throw new SyncApiError(0, "offline");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new SyncApiError(
      res.status,
      typeof data.error === "string" ? data.error : `http_${res.status}`,
      data,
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
  avatar_url: string | null;
  added_by: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface AuditWire {
  id: number;
  at: string;
  action: string;
  detail: Record<string, unknown>;
  actor_name: string | null;
  target_name: string | null;
}

// Builds the API surface over an injectable fetch (tests stub it;
// production uses the page fetch).
export function createSyncApi(fetchImpl: FetchImpl = fetch) {
  return {
    config: () =>
      request<{ enabled: boolean; version: number }>(fetchImpl, "GET", "/api/config"),
    me: () =>
      request<{
        email: string;
        role: string;
        display_name: string | null;
        avatar_url: string | null;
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
    removeAccount: (email: string) =>
      request<{ ok: boolean }>(fetchImpl, "DELETE", "/api/admin/accounts", { email }),
    audit: () => request<{ audit: AuditWire[] }>(fetchImpl, "GET", "/api/admin/audit"),
  };
}

export type SyncApi = ReturnType<typeof createSyncApi>;

// Human message for a sync failure, shared by switch + toast.
export function syncErrorMessage(err: unknown): string {
  if (err instanceof SyncApiError) {
    switch (err.code) {
      case "offline":
        return "Tidak ada koneksi internet. Coba lagi saat online.";
      case "sync_disabled":
        return "Sinkronisasi cloud belum diaktifkan di server.";
      case "not_allowlisted":
        return "Akun Google ini tidak terdaftar untuk toko ini.";
      case "unauthorized":
        return "Sesi berakhir. Masuk lagi untuk melanjutkan sinkronisasi.";
      case "read_only":
        return "Akun hanya lihat tidak bisa mengirim perubahan.";
      case "google_auth_failed":
        return "Masuk dengan Google gagal. Coba lagi.";
      default:
        return "Sinkronisasi gagal. Coba lagi sebentar lagi.";
    }
  }
  return "Sinkronisasi gagal. Coba lagi sebentar lagi.";
}

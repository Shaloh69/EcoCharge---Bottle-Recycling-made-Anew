const API = process.env.NEXT_PUBLIC_API_URL ?? "";

// ── token ────────────────────────────────────────────────────────────────────
export const auth = {
  // sessionStorage: cleared when the tab closes, never persists across sessions.
  // localStorage would expose the admin JWT to any XSS script indefinitely.
  // A companion cookie `admin_authed=1` (session-scoped, no token value) is set
  // so that the edge middleware can gate /dashboard routes without touching JWT.
  getToken: () =>
    typeof window !== "undefined"
      ? sessionStorage.getItem("admin_token")
      : null,
  setToken: (t: string) => {
    sessionStorage.setItem("admin_token", t);
    // Session cookie — expires when browser closes, no JS access (httpOnly not
    // possible from client, but value-less so nothing sensitive is exposed).
    document.cookie = "admin_authed=1; path=/; SameSite=Strict";
  },
  clear: () => {
    sessionStorage.removeItem("admin_token");
    sessionStorage.removeItem("admin_user");
    document.cookie = "admin_authed=; path=/; max-age=0; SameSite=Strict";
  },

  /**
   * The signed-in admin. Found 2026-08-20: the login response already returned
   * a real `user` object and it was being thrown away, while AdminSidebar
   * hard-coded "Admin / admin@ecocharge.ph" — so every admin saw the seed
   * account's identity regardless of who actually signed in. Same class of bug
   * as the sessions page's hardcoded mock data (2026-08-11). Stored in
   * sessionStorage next to the token so it shares the token's lifetime exactly.
   * Not sensitive: name/email of the account already signed in on this tab.
   */
  setUser: (u: User) => {
    sessionStorage.setItem("admin_user", JSON.stringify(u));
  },
  getUser: (): User | null => {
    if (typeof window === "undefined") return null;
    const raw = sessionStorage.getItem("admin_user");

    if (!raw) return null;
    try {
      return JSON.parse(raw) as User;
    } catch {
      return null;
    }
  },
};

// ── base fetch ───────────────────────────────────────────────────────────────
async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const tok = auth.getToken();
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      ...(opts.headers ?? {}),
    },
  });

  // A 401 means "your session ended" only when a session was actually sent.
  // Without a token it is a refusal (a wrong password is a 401 too), and
  // hard-redirecting to /login reloaded the sign-in page and wiped the error
  // before anyone could read it - found 2026-09-22 by exercising the failure.
  if (res.status === 401 && tok) {
    auth.clear();
    window.location.href = "/login";
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));

    // Keep the body and status on the error: a 422 carries one sentence per
    // field, and a 409/503 carries a `message` worth showing as it is.
    throw Object.assign(
      new Error((body as { error?: string }).error ?? `HTTP ${res.status}`),
      { status: res.status, body: body as ApiErrorBody },
    );
  }

  return res.json() as Promise<T>;
}

export interface ApiErrorBody {
  error?: string;
  message?: string;
  errors?: Record<string, string>;
}

/** What a failed admin call tells the person, in the server's own words when it has them. */
export function errorText(e: unknown, fallback: string): string {
  const b = (e as { body?: ApiErrorBody } | null)?.body;

  if (b?.errors) return Object.values(b.errors).join(" ");

  return b?.message ?? fallback;
}

/** A path on the API as a full URL (for a download link the browser opens itself). */
export const apiUrl = (path: string) => `${API}${path}`;

// ── conveyor configuration and dataset gathering ─────────────────────────────
export interface ConveyorField {
  id: string;
  group: "scanning" | "accepted" | "rejected" | "speeds";
  label: string;
  help: string;
  unit: "ms" | "s" | "%";
  min: number;
  max: number;
  default: number;
  value: number;
}

export interface ConveyorView {
  fields: ConveyorField[];
  /** How long the kiosk screen waits for the board's bin verdict. */
  bin_wait_ms: number;
  boards: Array<{
    kiosk_id: number;
    kiosk_name: string;
    applied: {
      at: number;
      clamped: boolean;
      matches: boolean | null;
      values: Record<string, number>;
    } | null;
  }>;
}

export type DatasetStatus = "recording" | "processing" | "ready" | "failed";

export interface DatasetSession {
  id: number;
  kiosk_id: number;
  label: string;
  notes: string | null;
  fps: number;
  conveyor: boolean;
  status: DatasetStatus;
  started_at: string;
  ended_at: string | null;
  processed_at: string | null;
  duration_s: number;
  video_count: number;
  frame_count: number;
  video_bytes: number;
  zip_bytes: number | null;
  error: string | null;
}

export interface DatasetOverview {
  kiosks: Array<{ id: number; name: string }>;
  active:
    | (DatasetSession & {
        live: {
          session_id: number;
          closing: boolean;
          recorder_connected: boolean;
          recorder_last_seen_s: number | null;
        } | null;
      })
    | null;
  sessions: DatasetSession[];
  ffmpeg: { ok: boolean; path: string };
  free_gb: number | null;
  defaults: { fps: number; segment_s: number; max_minutes: number };
}

// ── public probes ────────────────────────────────────────────────────────────
/**
 * Unauthenticated reachability probe against the real API's `/health`.
 * Used by the login screen's status rail — an operations console should tell
 * you whether the backend is actually up *before* you spend a login attempt
 * on it. Deliberately does not go through `req()`: that redirects to /login on
 * 401, which would be a redirect loop here, and this endpoint takes no token.
 */
export async function probeApiHealth(): Promise<{
  ok: boolean;
  ms: number;
  ts?: string;
}> {
  const t0 = performance.now();

  try {
    const res = await fetch(`${API}/health`, { cache: "no-store" });
    const ms = Math.round(performance.now() - t0);

    if (!res.ok) return { ok: false, ms };
    const body = (await res.json()) as { status?: string; ts?: string };

    return { ok: body.status === "ok", ms, ts: body.ts };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - t0) };
  }
}

// ── auth ─────────────────────────────────────────────────────────────────────
export const adminAuth = {
  login: (email: string, password: string) =>
    req<{ access_token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
};

// ── admin endpoints ──────────────────────────────────────────────────────────
export const admin = {
  overview: () => req<Overview>("/api/admin/overview"),
  kiosks: () => req<Kiosk[]>("/api/admin/kiosks"),
  telemetry: (id: number) =>
    req<Telemetry>(`/api/admin/kiosks/${id}/telemetry/latest`),
  // NOTE: unlike deposits/charging/transactions/ml-review, this endpoint
  // returns a bare array (verified against the live API 2026-08-20), as do
  // users and alerts. Typed accordingly rather than forced into Paginated.
  sessions: () => req<KioskSession[]>("/api/admin/sessions"),
  deposits: (page = 1) =>
    req<Paginated<Deposit>>(`/api/admin/deposits?page=${page}`),
  charging: (page = 1, status?: string) =>
    req<Paginated<ChargingSession>>(
      `/api/admin/charging?page=${page}${status ? `&status=${status}` : ""}`,
    ),
  transactions: (page = 1) =>
    req<Paginated<Transaction>>(`/api/admin/transactions?page=${page}`),
  users: () => req<User[]>("/api/admin/users"),
  alerts: () => req<Alert[]>("/api/admin/alerts"),
  mlReview: (page = 1, threshold = 0.7) =>
    req<Paginated<Deposit>>(
      `/api/admin/ml-review?page=${page}&threshold=${threshold}`,
    ),
  /**
   * Both directions use the `{ settings: {...} }` envelope the API actually
   * speaks (server_main/src/routes/admin.ts GET/PUT /settings).
   *
   * Found 2026-09-13: these were typed and sent FLAT. On load the page spread
   * `{ settings }` over its hardcoded defaults, so it only ever showed those
   * defaults. On save, that stray nested `settings` object rode along in the
   * body, zod accepted it, and the server wrote back the values loaded at page
   * open - silently discarding every edit while the page toasted "Settings
   * saved". Same failure class as the Paginated<T> bug: untyped at runtime,
   * wrong in a way nothing flagged.
   */
  settings: () =>
    req<{ settings: Record<string, string> }>("/api/admin/settings").then(
      (r) => r.settings,
    ),
  saveSettings: (settings: Record<string, string>) =>
    req<{ settings: Record<string, string> }>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }).then((r) => r.settings),
  analytics: () => req<Analytics>("/api/admin/analytics"),

  // ── conveyor configuration ──────────────────────────────────────────────────
  conveyor: () => req<ConveyorView>("/api/admin/conveyor"),
  saveConveyor: (values: Record<string, number>, reset = false) =>
    req<ConveyorView>("/api/admin/conveyor", {
      method: "PUT",
      body: JSON.stringify({ values, reset }),
    }),

  // ── dataset gathering ───────────────────────────────────────────────────────
  dataset: () => req<DatasetOverview>("/api/admin/dataset"),
  startDataset: (b: {
    kiosk_id: number;
    label: string;
    notes?: string;
    fps?: number;
    conveyor?: boolean;
  }) =>
    req<DatasetSession>("/api/admin/dataset/start", {
      method: "POST",
      body: JSON.stringify(b),
    }),
  stopDataset: (kiosk_id: number) =>
    req<{ session_id: number }>("/api/admin/dataset/stop", {
      method: "POST",
      body: JSON.stringify({ kiosk_id }),
    }),
  datasetLink: (id: number) =>
    req<{ path: string }>(`/api/admin/dataset/${id}/download-link`, {
      method: "POST",
    }),
  reprocessDataset: (id: number, fps?: number) =>
    req<{ session_id: number }>(`/api/admin/dataset/${id}/reprocess`, {
      method: "POST",
      body: JSON.stringify(fps === undefined ? {} : { fps }),
    }),
  deleteDataset: (id: number) =>
    req<{ deleted: boolean }>(`/api/admin/dataset/${id}`, {
      method: "DELETE",
    }),

  // ── kiosk CRUD ──────────────────────────────────────────────────────────────
  createKiosk: (name: string, location: string) =>
    req<Kiosk & { api_key: string }>("/api/admin/kiosks", {
      method: "POST",
      body: JSON.stringify({ name, location }),
    }),
  updateKiosk: (id: number, data: { name?: string; location?: string }) =>
    req<Kiosk>(`/api/admin/kiosks/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteKiosk: (id: number) =>
    req<{ deleted: boolean }>(`/api/admin/kiosks/${id}`, { method: "DELETE" }),

  // ── kiosk commands ───────────────────────────────────────────────────────────
  sendCommand: (kioskId: number, command_type: string, payload?: object) =>
    req<{ command_id: number; command_type: string; queued: boolean }>(
      `/api/admin/kiosks/${kioskId}/command`,
      { method: "POST", body: JSON.stringify({ command_type, payload }) },
    ),
  commandHistory: (kioskId: number, limit = 50) =>
    req<KioskCommand[]>(`/api/admin/kiosks/${kioskId}/commands?limit=${limit}`),
};

// ── types ────────────────────────────────────────────────────────────────────
export interface User {
  id: number;
  name: string;
  email: string;
  phone?: string;
  credit_balance: number;
  is_admin: boolean;
  created_at: string;
  /** A temporary kiosk account (prompt 19); null for a registered user. */
  guest?: {
    number: string;
    status: "active" | "claimed" | "expired";
    last_active_at: string;
    /** What a claim moved or an expiry forfeited; null while active. */
    closed_credits: number | null;
  } | null;
}
export interface Kiosk {
  id: number;
  name: string;
  location: string;
  status: "online" | "offline" | "error";
  last_seen_at: string | null;
  bin_level: number | null;
  /** The list endpoint returns each kiosk's device key (admin only): treat it as a credential. */
  api_key?: string;
}
export interface Telemetry {
  id: number;
  kiosk_id: number;
  bin_level?: number;
  port_data: object;
  timestamp: string;
}
export interface KioskSession {
  id: number;
  user_id: number;
  kiosk_id: number;
  started_at: string;
  ended_at?: string | null;
  // The endpoint joins these in; the table used to ignore them and render
  // "User #2" / "Kiosk #2" instead of the real names it was already being sent.
  user?: { name: string; email: string } | null;
  kiosk?: { name: string } | null;
}
export interface Deposit {
  id: number;
  session_id: number;
  brand: string;
  volume_ml: number;
  condition: string;
  confidence: number;
  credits_awarded: number;
  timestamp: string;
}
/**
 * Corrected 2026-09-22: the server has always sent `ended_at`, `watt_snapshot`,
 * `user` and `kiosk` (routes/admin.ts GET /charging maps all four from a real
 * Prisma include), but this interface only ever declared the first five
 * fields - the same "the client type never matched what the server actually
 * sends" bug this project has hit before (KioskSession's user/kiosk join,
 * the dropped telemetry fields). Every admin page that used this type
 * rendered "User #4" / "Kiosk #4" instead of a real name it was already
 * being sent, and had no way to show when a session ended.
 */
export interface ChargingSession {
  id: number;
  user_id: number;
  kiosk_id: number;
  port_number: number;
  credits_used: number;
  duration_seconds: number;
  watt_snapshot: number | null;
  status: "active" | "completed" | "interrupted" | "error";
  started_at: string;
  ended_at?: string | null;
  user?: { name: string; email: string } | null;
  kiosk?: { name: string } | null;
}
/**
 * Corrected 2026-09-22, the same gap ChargingSession had: the server has
 * always also sent `ref_type`, `ref_id` and `user` (routes/admin.ts GET
 * /transactions, a real Prisma include), but this interface only ever
 * declared the first five fields. `ref_type` is a free-form string
 * (`CreditTransaction.refType`, `VarChar(60)`, nullable) - the real values
 * written today are "bottle_deposit", "charging_session" and
 * "charging_refund" (`services/creditService.ts`'s callers); there is no
 * "admin_adjustment" or equivalent anywhere yet, confirming a manual
 * adjustment has no server side to write one.
 */
export interface Transaction {
  id: number;
  user_id: number;
  type: "EARN" | "SPEND";
  amount: number;
  balance_after: number;
  ref_type?: string | null;
  ref_id?: number | null;
  timestamp: string;
  user?: { name: string; email: string } | null;
}
export interface Alert {
  type: string;
  kiosk_id: number;
  kiosk_name: string;
  message: string;
  // Real vocabulary the backend actually emits (src/routes/admin.ts GET
  // /alerts) — "warning"/"error" never occur; fixed 2026-08-11 after a
  // design-review pass found the strip and alerts page were both silently
  // failing to flag the one real offline kiosk because of this mismatch.
  severity: "critical" | "high" | "medium" | "low";
  timestamp: string;
}
export interface Overview {
  total_users: number;
  total_deposits: number;
  active_charging: number;
  total_credits_earned: number;
  kiosks_online: number;
}
/**
 * The real paginated envelope: `{ items, total, pages, page }`.
 *
 * Found 2026-08-20: this interface used to declare `items?`, `deposits?`,
 * `sessions?` and `transactions?` as four *optional* alternates, so
 * `r.deposits ?? []` typechecked cleanly while always evaluating to `[]` at
 * runtime — the API only ever sends `items`. Five pages (deposits, charging,
 * credits, ml-review, sessions) each read a key that never existed and
 * rendered a permanently empty table. It went unnoticed because those tables
 * genuinely had no rows yet; the moment real deposits existed the console
 * would have shown nothing, with no error anywhere. `items` is required now
 * precisely so a wrong accessor fails the build instead of failing silently.
 */
export interface Paginated<T> {
  items: T[];
  total: number;
  pages: number;
  page: number;
}
export interface Analytics {
  days: Array<{
    date: string;
    kwh_consumed: number;
    /** Part of kwh_consumed estimated at the reference draw (not metered). */
    kwh_estimated?: number;
    credits_issued: number;
    /** Confirmed deposits - the bottle reached the bin. Added 2026-10-01. */
    bottles?: number;
    pet_kg?: number;
    /** Recycling value of the PET collected. */
    revenue_php?: number;
    /** Electricity the charging ports used. */
    cost_php?: number;
    /** revenue_php - cost_php. */
    gain_loss_php: number;
  }>;
  rates?: { electricity_php_per_kwh: number; pet_php_per_kg: number };
}
/**
 * One port as the device actually reports it.
 *
 * Field names corrected 2026-09-11: this declared `current_a`/`voltage_v`, but
 * the firmware and the API have always used `current`/`voltage`, so every
 * reading rendered as "—" no matter what the hardware sent. TypeScript could
 * not catch it because the values arrive as untyped JSON from an SSE stream.
 * `overcurrent` was missing entirely — the one signal that matters most for
 * safety.
 */
export interface TelemetryPort {
  port: number;
  current: number;
  voltage: number;
  /** REAL power from rev 5.1.0+ firmware. Absent on older frames. */
  watts?: number;
  relay_on: boolean;
  overcurrent?: boolean;
  /** Current is flowing although the relay is open: contacts may be welded. */
  welded_relay_suspected?: boolean;
}

/**
 * Per-port session + load-metering view, broadcast as `portStatus` alongside
 * the raw frame. Single producer: getPortStatus in server routes/kiosk.ts.
 */
export interface PortStatus {
  port: number;
  available: boolean;
  relay_on: boolean;
  watts: number;
  watts_measured?: boolean;
  /** False while the relay is open: the socket is dead and the reading is pickup. */
  voltage_valid?: boolean;
  remaining_seconds: number | null;
  elapsed_seconds: number | null;
  device_class?:
    | "idle"
    | "phone"
    | "powerbank"
    | "laptop"
    | "unsupported"
    | null;
  device_label?: string | null;
  energy_wh?: number | null;
  energy_budget_wh?: number | null;
  metering?: "enforced" | "monitoring" | "untrusted";
  max_device_watts?: number;
}
export interface KioskCommand {
  id: number;
  command_type: string;
  payload: Record<string, unknown>;
  // Real vocabulary per analyzation.md SS4 (DeviceCommand.status) - this type
  // was missing FAILED/EXPIRED entirely until 2026-08-11, so the command
  // audit log's badge logic could never have matched those two real states.
  status: "PENDING" | "ACKED" | "FAILED" | "EXPIRED";
  created_at: string;
  acked_at?: string;
}
/** Why a bin level is missing, so the console can say which. */
export type BinStatus =
  | "ok"
  | "no_echo"
  | "no_reading"
  | "out_of_range"
  // bin_full_cm is not nearer than bin_empty_cm (or one is non-positive), so
  // no percentage can be computed. A Settings mistake, not a sensor fault.
  | "bad_calibration";

export interface UltrasonicReading {
  entrance_cm?: number;
  bin_top_cm?: number;
  bin_bot_cm?: number;
}

/**
 * Per-sensor reason a distance failed, from ESP32-A 5.5.0.
 *
 * `400.0 cm` is ULTRASONIC_MAX_DISTANCE_CM, the firmware's no-echo timeout
 * value, and it used to be the answer to two opposite questions: ECHO never
 * rose (supply, ground, TRIG, or a divider below the logic threshold) versus
 * ECHO rose and never fell (a shorted line). `idle_high` counts how many of
 * N samples find ECHO high with nothing triggered - 0 means a powered sensor
 * holding the line low, all N means shorted high, anything between means the
 * pin is floating.
 */
export interface UltrasonicFault {
  entrance?: string;
  bin_top?: string;
  bin_bot?: string;
  idle_high?: string;
}

export interface SseEvent {
  type: "telemetry" | "overview" | "unsupportedLoad";
  fsmState?: string;
  bottleAtEntrance?: boolean;
  kioskId?: number;
  portData?: TelemetryPort[];
  portStatus?: PortStatus[];
  // unsupportedLoad
  port?: number;
  watts?: number | null;
  maxWatts?: number;
  refundedCredits?: number;
  message?: string;
  // NULLABLE on purpose - the server sends null when the bin sensor cannot be
  // believed, and null is not zero. See services/binLevelService.ts.
  binLevel?: number | null;
  binStatus?: BinStatus;
  binDistanceCm?: number | null;
  ultrasonic?: UltrasonicReading | null;
  ultrasonicFault?: UltrasonicFault | null;
  sensorLink?: boolean | null;
  // overview fields:
  total_users?: number;
  total_deposits?: number;
  active_charging?: number;
  total_credits_earned?: number;
  kiosks_online?: number;
}

// ── Live event stream (long-poll) ────────────────────────────────────────────
/**
 * Live admin events: telemetry, overview, unsupported-load alerts.
 *
 * LONG-POLL, NOT SSE — changed 2026-09-13. Cloudflare Quick Tunnels do not
 * support Server-Sent Events (their own docs say so), and this console is only
 * ever reached through one. Measured: the stream's headers arrived instantly
 * but ZERO bytes of events followed in 70 s. So the dashboard sat on "Waiting
 * for telemetry" while the API was broadcasting a frame every 5 s.
 *
 * It also explains why nobody noticed. The 2026-08-11 fix below moved the
 * "connected" badge from first-message to `onopen`, which was right for plain
 * SSE — but through a quick tunnel `onopen` fires (headers arrive) while no
 * data ever does, so the badge read LIVE on a dead stream. Here `onOpen` fires
 * only once a poll has actually returned a body.
 *
 * The name is kept so callers did not have to change. Same events, same shapes.
 */
export function openAdminSSE(
  onEvent: (event: SseEvent) => void,
  onError?: () => void,
  onOpen?: () => void,
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let after = -1; // -1 asks the server for a full snapshot first
  let opened = false;

  const loop = async () => {
    while (!stopped) {
      controller = new AbortController();
      // Longer than the server's 25 s hold, so a slow tunnel isn't a failure.
      const timeout = setTimeout(() => controller?.abort(), 40_000);

      try {
        const tok = auth.getToken();
        const res = await fetch(`${API}/api/admin/events?after=${after}`, {
          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
          cache: "no-store",
          signal: controller.signal,
        });

        if (res.status === 401) {
          auth.clear();
          window.location.href = "/login";

          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const body = (await res.json()) as { seq: number; events: SseEvent[] };

        if (!opened) {
          opened = true;
          onOpen?.();
        }
        after = body.seq;
        for (const ev of body.events) {
          try {
            onEvent(ev);
          } catch {
            /* one bad handler must not stop the stream */
          }
        }
      } catch {
        if (stopped) return;
        opened = false;
        onError?.();
        await new Promise((r) => setTimeout(r, 3000));
      } finally {
        clearTimeout(timeout);
      }
    }
  };

  void loop();

  return () => {
    stopped = true;
    controller?.abort();
  };
}

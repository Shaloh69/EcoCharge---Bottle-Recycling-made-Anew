const API = process.env.NEXT_PUBLIC_API_URL ?? "";

// ── token helpers ────────────────────────────────────────────────────────────
export const token = {
  get: () =>
    typeof window !== "undefined" ? sessionStorage.getItem("token") : null,
  set: (t: string) => sessionStorage.setItem("token", t),
  // No `clear` on purpose: clearing the token alone left the session open on
  // the server. End a visit with endKioskSession() / leaveToStart() below.
};
export const session = {
  get: () =>
    typeof window !== "undefined" ? sessionStorage.getItem("session") : null,
  set: (id: string) => sessionStorage.setItem("session", id),
};
export const userStore = {
  get: () => {
    const s =
      typeof window !== "undefined" ? sessionStorage.getItem("user") : null;

    return s ? JSON.parse(s) : null;
  },
  set: (u: object) => sessionStorage.setItem("user", JSON.stringify(u)),
};

// ── ending a visit (brief 16 §11b K2) ────────────────────────────────────────
/** Where every finished visit lands, and what the next person sees. */
export const HOME = "/start";

/**
 * End one person's use of the kiosk, completely.
 *
 * Added 2026-09-19. Nothing used to end a session: `endSession` had no
 * caller and the only `token.clear()` was in the 401 handler, so someone who
 * walked away left their session and credits to whoever touched the screen
 * next. Every end path - Done, both receipts, the idle timeout, a 401 - now
 * comes through here.
 *
 * The screen forgets FIRST, whatever the network does: `sessionStorage` on
 * this app holds only per-visit data (token, session, user, lastDeposit,
 * chargingSession), so it is cleared whole rather than key by key, which also
 * covers any key added later. Anything that must outlive a visit belongs in
 * localStorage. Then the server is told, which also kills the token there
 * (kiosk tokens are bound to their session, middleware/auth.ts). If that call
 * fails, the token still dies when the next person links or after 30 minutes.
 */
export async function endKioskSession({
  serverEnded = false,
}: { serverEnded?: boolean } = {}): Promise<void> {
  if (typeof window === "undefined") return;
  const tok = token.get();
  const sid = session.get();

  sessionStorage.clear();
  // After a 401 the server has already ended it; telling it again only
  // earns a second 401.
  if (!tok || !sid || serverEnded) return;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);

  try {
    await fetch(`${API}/api/kiosk/sessions/${sid}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tok}` },
      signal: ctl.signal,
    });
  } catch {
    // Offline or slow: the server-side backstops above still end it.
  } finally {
    clearTimeout(timer);
  }
}

let leaving = false;

/**
 * End the visit and land on the start screen.
 *
 * A full page load, not a router push: it drops every piece of in-memory
 * state the last person's pages held (names, balances), which a client-side
 * navigation would keep alive in the JS heap.
 */
export async function leaveToStart(
  opts: { serverEnded?: boolean } = {},
): Promise<void> {
  if (typeof window === "undefined" || leaving) return;
  leaving = true;
  await endKioskSession(opts);
  window.location.replace(HOME);
}

// ── base fetch ───────────────────────────────────────────────────────────────
async function req<T>(
  url: string,
  opts: RequestInit = {},
  { auth = true }: { auth?: boolean } = {},
): Promise<T> {
  const tok = auth ? token.get() : null;
  const res = await fetch(url, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      ...(opts.headers ?? {}),
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = (body as { error?: string }).error ?? `HTTP ${res.status}`;

    // The session is over on the server (ended, taken over by a new link, or
    // expired), so it is over on the screen too. Only when a token was sent:
    // a 401 on a request that carried none means this page ran without a
    // session, and reloading /start for that would loop.
    if (res.status === 401 && tok && typeof window !== "undefined") {
      console.warn(`[api] 401 on ${url} — session over, returning to ${HOME}`);
      void leaveToStart({ serverEnded: true });
    }

    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

// ── auth ─────────────────────────────────────────────────────────────────────
export const auth = {
  login: (email: string, password: string) =>
    req<{ access_token: string; user: User }>(`${API}/api/auth/login`, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (name: string, email: string, password: string, phone?: string) =>
    req<{ access_token: string; user: User }>(`${API}/api/auth/register`, {
      method: "POST",
      body: JSON.stringify({ name, email, password, phone }),
    }),
  // `guest` was removed 2026-09-18 with guest mode itself. A session now
  // starts by pairing a phone; see kioskApi.startPairing below.
};

// ── temporary guest accounts (prompt 19, 2026-10-03) ─────────────────────────
/**
 * A guest is ONE PERSON's own temporary account - a guest number and a PIN -
 * never a shared "guest" (that was removed 2026-09-18). Both calls hand back a
 * KIOSK token, the same kind pairing gives, so a guest visit ends exactly like
 * any other: through leaveToStart().
 */
export interface GuestUser {
  id: number;
  name: string;
  credit_balance: number;
  is_guest: true;
  guest_number: string;
  /** 3 days after the last sign-in; credits are lost after it (D2). */
  guest_expires_at: string;
}

export interface GuestSignIn {
  access_token: string;
  session_id: number;
  user: GuestUser;
}

/** Shown once: the PIN is never returned by any endpoint again. */
export interface GuestCreated extends GuestSignIn {
  guest_number: string;
  pin: string;
  expiry_days: number;
}

/** An API refusal the page designs for (H1, H2, H4), kept apart from a dead network (H3). */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public body: Record<string, unknown>,
  ) {
    super(code);
  }
}

async function guestPost<T>(path: string, body: object): Promise<T> {
  // Not req(): these run with no token, and a 401 here means "no match", not
  // "your visit is over" - req() would send the screen home for it.
  const res = await fetch(`${API}/api/guest/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    throw new ApiError(res.status, String(data.error ?? `HTTP ${res.status}`), data);
  }

  return data as T;
}

export const guestApi = {
  create: (kiosk_id: number) => guestPost<GuestCreated>("create", { kiosk_id }),
  signIn: (kiosk_id: number, guest_number: string, pin: string) =>
    guestPost<GuestSignIn>("sign-in", { kiosk_id, guest_number, pin }),
  /** At the kiosk, after a guest paired the app (D3). Uses the NEW session's token. */
  claimOffer: () =>
    req<{ moved: number; new_balance: number; guest_number: string }>(
      `${API}/api/guest/claim-offer`,
      { method: "POST" },
    ),
};

/** Start a visit from a sign-in or create response, as /auth does after a scan. */
export function beginGuestVisit(r: GuestSignIn) {
  token.set(r.access_token);
  session.set(String(r.session_id));
  userStore.set(r.user);
}

/** The signed-in person, if they are a guest. Read after mount only. */
export function currentGuest(): GuestUser | null {
  const u = userStore.get();

  return u?.is_guest ? (u as GuestUser) : null;
}

// ── kiosk session ────────────────────────────────────────────────────────────
/** What a bottle earns and what a credit buys — see GET /api/kiosk/tariff. */
export interface Tariff {
  tiers: Array<{
    /** Small / Medium / Large - two rows each in thesis Table 2.3. */
    label: string;
    /** Added 2026-10-01; optional so an older API build does not break the page. */
    min_ml?: number;
    /** Null on the largest tier, which is an open-ended "and above". */
    max_ml: number | null;
    /** The range this row actually pays, e.g. "237–499 mL". */
    size_label?: string;
    /** Points; can be a half (a 190 mL bottle earns 0.5). */
    credits: number;
  }>;
  minutes_per_credit: number;
  max_charging_seconds: number;
  /** Added 2026-09-13; optional so an older API build does not break the page. */
  wh_per_credit?: number;
  /** Added 2026-10-01: points go faster above reference_watts when on. */
  power_rate_enabled?: boolean;
  reference_watts?: number;
  max_device_watts?: number;
  load_limits_enforced?: boolean;
}

export interface PairingCode {
  session_token: string;
  expires_at: string;
  /** Seconds the code has left. Optional: older API builds do not send it. */
  expires_in?: number;
  /** https link to the website's /pair page; empty if the server has no website URL. */
  qr_url: string;
}

export const kioskApi = {
  /**
   * Ask the server for a pairing code to display as a QR.
   *
   * The code is minted server-side with a CSPRNG. It used to be built in the
   * browser from `Date.now()` + `Math.random()`, which is not a cryptographic
   * generator - and whoever holds the code can collect an access token.
   */
  startPairing: (kioskId: number, { saveGuest = false } = {}) =>
    req<PairingCode>(
      `${API}/api/kiosk/${kioskId}/pair`,
      { method: "POST" },
      // Only "Save to my app" (/auth?save=1) sends the signed-in guest's
      // token, so the code carries the offer (D3). Otherwise never: the
      // page's effects run BEFORE KioskRoot's K2 guard has ended a leftover
      // visit, and the server answers a non-guest token here with a 401.
      { auth: saveGuest },
    ),

  /**
   * Credit tiers and minutes-per-credit, read live from server settings.
   *
   * Public (no token) because the Start Now screen shows these before the user
   * has chosen guest-or-account. Never hardcode these numbers in the UI — an
   * admin can change them at runtime.
   */
  tariff: () => req<Tariff>(`${API}/api/kiosk/tariff`),

  /**
   * Current state of all four charging ports.
   *
   * SSE (`openKioskSSE`) is the live channel, but it only pushes when the ESP32
   * reports telemetry — so a page that opens between pushes would render an
   * empty rail. Fetch this once on mount for the initial state, then let SSE
   * take over.
   */
  ports: (kiosk_id: number) =>
    req<PortStatus[]>(`${API}/api/kiosk/${kiosk_id}/ports`),

  startSession: (kiosk_id: number) =>
    req<{ id: number }>(`${API}/api/kiosk/sessions`, {
      method: "POST",
      body: JSON.stringify({ kiosk_id }),
    }),
  endSession: (session_id: number) =>
    req<object>(`${API}/api/kiosk/sessions/${session_id}`, {
      method: "DELETE",
    }),
  recordDeposit: (
    session_id: number,
    brand: string,
    volume_ml: number,
    condition: string,
    confidence: number,
  ) =>
    req<{ deposit: Deposit; credits_awarded: number; new_balance: number }>(
      `${API}/api/kiosk/deposits`,
      {
        method: "POST",
        body: JSON.stringify({
          session_id,
          brand,
          volume_ml,
          condition,
          confidence,
        }),
      },
    ),

  // AI approved — create pending deposit, tell ESP32 to drop bottle
  approveBottle: (
    session_id: number,
    brand: string | null,
    volume_ml: number | null,
    condition: string | null,
    confidence: number,
  ) =>
    req<{ deposit_id: number; status: string; credits_pending: number }>(
      `${API}/api/kiosk/bottle/approve`,
      {
        method: "POST",
        body: JSON.stringify({
          session_id,
          brand,
          volume_ml,
          condition,
          confidence,
        }),
      },
    ),

  // AI rejected — the belt STOPS and holds (A 5.13.0; it no longer reverses).
  // The screen asks the person to take the bottle, then calls clearBelt.
  rejectBottle: (session_id: number) =>
    req<{ rejected: boolean }>(`${API}/api/kiosk/bottle/reject`, {
      method: "POST",
      body: JSON.stringify({ session_id }),
    }),

  // The belt is empty (camera AI and entrance sensor agree): let the board
  // accept the next bottle.
  clearBelt: (session_id: number) =>
    req<{ cleared: boolean }>(`${API}/api/kiosk/bottle/clear`, {
      method: "POST",
      body: JSON.stringify({ session_id }),
    }),
};

// ── charging ─────────────────────────────────────────────────────────────────
export const charging = {
  start: (kiosk_id: number, port_number: number, credits = 1) =>
    req<{ charging_session: ChargingSession; new_balance: number }>(
      `${API}/api/charging/start`,
      {
        method: "POST",
        body: JSON.stringify({ kiosk_id, port_number, credits }),
      },
    ),
  stop: (charging_id: number) =>
    req<object>(`${API}/api/charging/stop/${charging_id}`, { method: "POST" }),
  active: () => req<ChargingSession[]>(`${API}/api/charging/active`),
};

// ── user ─────────────────────────────────────────────────────────────────────
export const user = {
  me: () => req<User>(`${API}/api/users/me`),
  credits: () => req<{ credit_balance: number }>(`${API}/api/users/me/credits`),
};

// ── AI detect ────────────────────────────────────────────────────────────────
/** Above /api/detect's own 12 s limit, so its clearer error wins when it can. */
export const DETECT_TIMEOUT_MS = 15_000;

export async function detectBottle(
  imageBlob: Blob,
  sessionId?: string,
): Promise<DetectionResult> {
  const form = new FormData();

  form.append("image", imageBlob, "capture.jpg");

  const url = sessionId ? `/api/detect?session_id=${sessionId}` : "/api/detect";
  // The route gives up on the AI server at 12 s; this covers the kiosk's own
  // server hanging, which would otherwise hold "don't remove your bottle" up
  // until the 180 s idle cap sent the screen home with no word said.
  const res = await fetch(url, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(DETECT_TIMEOUT_MS),
  });

  if (!res.ok) throw new Error(`AI error ${res.status}`);

  return res.json();
}

// ── Port status ───────────────────────────────────────────────────────────────

/**
 * One charging port, as the server reports it.
 *
 * Shape matches `getPortStatus` in server/server_main/src/routes/kiosk.ts, which
 * is the single producer for both the REST route and the SSE broadcast — so this
 * type covers both. Four ports, always: the loop there is a hardcoded 1..4
 * matching the real hardware. (The design deck shows six on some pages; the
 * hardware wins — see 02-design-mandate.md §4.6.)
 */
export interface PortStatus {
  port: number;
  available: boolean;
  relay_on: boolean;
  voltage: number;
  current: number;
  watts: number;
  /** Counts down to 0. Null when the port is free. */
  remaining_seconds: number | null;
  /** Counts up from session start. Null when the port is free. */
  elapsed_seconds: number | null;
  /** ISO timestamp the active session began. Null when the port is free. */
  started_at: string | null;
  /**
   * What is plugged in, judged by measured draw (added 2026-09-13). Null when
   * the sensor is not trusted yet - the kiosk shows nothing rather than a
   * guess made from noise. Phone vs power bank overlaps in practice, so the
   * label is "most likely", never identification.
   */
  device_class?:
    | "idle"
    | "phone"
    | "powerbank"
    | "laptop"
    | "unsupported"
    | null;
  device_label?: string | null;
  /** Energy used this session and what the spent credits allow. */
  energy_wh?: number | null;
  energy_budget_wh?: number | null;
  /** enforced | monitoring | untrusted - see loadMeteringService.ts. */
  metering?: "enforced" | "monitoring" | "untrusted";
  max_device_watts?: number;
  /**
   * Real power (mean of v*i), as opposed to `watts`. Declared 2026-09-14: the
   * server has sent both since the load-metering work, but this interface only
   * listed `watts`, so the measured figure was invisible to every kiosk
   * screen. Exactly the failure shape as the admin console's `current_a` /
   * `voltage_v` mismatch - JSON over the wire is untyped, so nothing complains.
   */
  watts_measured?: number | null;
  /**
   * False while the relay is open. An idle port still shows tens of volts of
   * phantom pickup on a floating conductor, which is not mains presence, so
   * the number must not be displayed as though it were.
   */
  voltage_valid?: boolean;
}

/** Sent when a port is cut for drawing more than a phone/power bank/laptop. */
export interface UnsupportedLoadNotice {
  port: number;
  message: string;
  refundedCredits: number;
  /** Local receipt time, so the notice can expire on its own. */
  at: number;
}

// ── SSE event types ───────────────────────────────────────────────────────────
export interface KioskSSEEvent {
  // port telemetry broadcast
  type?: "ports" | "bottleInBin" | "unsupportedLoad" | "nudgeDone";
  ports?: PortStatus[];
  // unsupportedLoad
  port?: number;
  watts?: number | null;
  maxWatts?: number;
  refundedCredits?: number;
  message?: string;
  // bottle FSM fields
  bottleAtEntrance?: boolean;
  fsmState?: string;
  // nudgeDone — the firmware has stopped the belt and the bottle is still.
  // The scan loop captures on this rather than on a blind timer that free-ran
  // against the firmware's own and drifted into the moving window.
  seq?: number;
  stillMs?: number | null;
  // bin confirmation
  confirmed?: boolean;
  deposit_id?: number;
  credits_awarded?: number;
  // legacy fields
  portData?: Array<{
    port: number;
    current_a: number;
    voltage_v: number;
    relay_on: boolean;
  }>;
  // ── Bin + raw sensors (added 2026-09-14) ───────────────────────────────────
  // `binLevel` is NULLABLE on purpose and null is not zero. The server returns
  // null whenever the ultrasonic is not echoing, which is its state today: all
  // three channels report exactly 400.0 cm, the firmware's no-echo timeout
  // constant. Rendering that as 0% would show an empty bin on a bin nobody is
  // actually measuring, which is precisely what this screen used to do.
  binLevel?: number | null;
  binStatus?: BinStatus;
  binDistanceCm?: number | null;
  binAlmostFull?: boolean;
  binFull?: boolean;
  ultrasonic?: UltrasonicReading | null;
  /** Per-sensor fault codes from ESP32-A (ultrasonic.c): ok, no_echo_start,
   *  stuck_high, high_before_trig, out_of_range. Sent since the server added
   *  it; read by the kiosk only since 2026-09-20 (KIOSK-EVENTS.md A6/A7). */
  ultrasonicFault?: UltrasonicFault | null;
  sensorLink?: boolean | null;
}

export interface UltrasonicFault {
  entrance?: string;
  bin_top?: string;
  bin_bot?: string;
}

/** Why a bin level is missing, so the UI can say which, not just "—". */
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

/** Everything the kiosk knows about the machine itself, as opposed to a port. */
export interface KioskSensors {
  binLevel: number | null;
  binStatus: BinStatus;
  binDistanceCm: number | null;
  binAlmostFull: boolean;
  binFull: boolean;
  ultrasonic: UltrasonicReading | null;
  /**
   * Why each ultrasonic has (or has no) reading. Before 2026-09-20 the kiosk
   * dropped this field, so a faulted sensor looked exactly like a missing one
   * and pages guessed "no echo" from a 400 cm distance (brief §11).
   */
  ultrasonicFault: UltrasonicFault | null;
  /** ESP32-A's UART link to ESP32-B. Null until a frame says. */
  sensorLink: boolean | null;
  fsmState: string | null;
  bottleAtEntrance: boolean;
  /** Wall-clock ms of the last frame carrying sensor data, or 0. */
  receivedAt: number;
}

export const NO_SENSORS: KioskSensors = {
  binLevel: null,
  binStatus: "no_reading",
  binDistanceCm: null,
  binAlmostFull: false,
  binFull: false,
  ultrasonic: null,
  ultrasonicFault: null,
  sensorLink: null,
  fsmState: null,
  bottleAtEntrance: false,
  receivedAt: 0,
};

/**
 * The machine's sensors from one live event, or null when the event carried
 * none (a bottleInBin or unsupportedLoad event must not blank them back to
 * unknown). Shared by usePorts and the deposit page, which listens for its
 * own events, so both judge the machine the same way (hooks/useMachineState).
 */
export function sensorsFromEvent(event: KioskSSEEvent): KioskSensors | null {
  if (event.binStatus === undefined && event.ultrasonic === undefined) {
    return null;
  }

  return {
    binLevel: event.binLevel ?? null,
    binStatus: event.binStatus ?? "no_reading",
    binDistanceCm: event.binDistanceCm ?? null,
    binAlmostFull: event.binAlmostFull ?? false,
    binFull: event.binFull ?? false,
    ultrasonic: event.ultrasonic ?? null,
    ultrasonicFault: event.ultrasonicFault ?? null,
    sensorLink: event.sensorLink ?? null,
    fsmState: event.fsmState ?? null,
    bottleAtEntrance: event.bottleAtEntrance ?? false,
    receivedAt: Date.now(),
  };
}

// ── Live kiosk events (long-poll) ────────────────────────────────────────────
/**
 * Port status, bottleAtEntrance, bottleInBin and unsupportedLoad events.
 *
 * LONG-POLL, NOT SSE — changed 2026-09-13. Cloudflare Quick Tunnels do not
 * support Server-Sent Events, and this app reaches the API through one (it
 * needs HTTPS for the camera). Measured: headers instantly, then zero bytes of
 * events in 70 s. The consequence was worse than a stale slot rail: the
 * deposit flow waits for `bottleInBin` over this channel, so every deposit
 * through the public URL would have run out its 12 s timeout and awarded
 * nothing. The name is kept so callers did not change; events are identical.
 */
export function openKioskSSE(
  kioskId: number,
  onEvent: (event: KioskSSEEvent) => void,
  onError?: () => void,
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let after = -1; // -1 asks for the current port status first

  const loop = async () => {
    while (!stopped) {
      controller = new AbortController();
      // Longer than the server's 25 s hold, so a slow tunnel isn't a failure.
      const timeout = setTimeout(() => controller?.abort(), 40_000);

      try {
        const tok = token.get();
        const res = await fetch(
          `${API}/api/kiosk/${kioskId}/events?after=${after}`,
          {
            headers: tok ? { Authorization: `Bearer ${tok}` } : {},
            cache: "no-store",
            signal: controller.signal,
          },
        );

        // Same rule as req(): a token the server refuses means the visit is
        // over, and this loop is often the only request a person standing
        // still is making.
        if (res.status === 401 && tok) {
          stopped = true;
          void leaveToStart({ serverEnded: true });

          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as {
          seq: number;
          events: KioskSSEEvent[];
        };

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

// ── types ────────────────────────────────────────────────────────────────────
export interface User {
  id: number;
  name: string;
  email: string;
  phone?: string;
  credit_balance: number;
  qr_code: string;
}
export interface Deposit {
  id: number;
  brand: string;
  volume_ml: number;
  condition: string;
  confidence: number;
  credits_awarded: number;
  timestamp: string;
}
export interface ChargingSession {
  id: number;
  port_number: number;
  credits_used: number;
  duration_seconds: number;
  status: string;
  started_at: string;
}
export interface DetectionResult {
  detected: boolean;
  /** An object is on the belt that is not a PET bottle (t16+ detector). */
  non_pet?: boolean;
  confidence: number;
  brand: string;
  brand_confidence: number;
  volume_ml: number;
  volume_confidence: number;
  condition: string;
  condition_confidence: number;
  bounding_box?: number[];
}

export interface BinConfirmEvent {
  type: "bottleInBin";
  confirmed: boolean;
  deposit_id?: number;
  credits_awarded: number;
}

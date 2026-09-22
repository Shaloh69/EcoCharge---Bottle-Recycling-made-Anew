// A mock of the EcoCharge admin API, for design review of the admin console.
//
//   node ops/ui-mock-api.mjs            # listens on 127.0.0.1:3199
//
// then start a SECOND dev server that talks to it (never the live API):
//
//   cd client/web_console
//   NEXT_PUBLIC_API_URL=http://127.0.0.1:3199 NODE_OPTIONS=--dns-result-order=ipv4first \
//     npx next dev -p 3113 -H 127.0.0.1
//
// and sign in without a password by seeding a session on http://127.0.0.1:3113 :
//   sessionStorage.admin_token = 'mock'
//   sessionStorage.admin_user  = JSON.stringify({id:1,name:'Ada Reyes',email:'ada@ecocharge.example',is_admin:true})
//   document.cookie = 'admin_authed=1; path=/'
//
// Why it exists: the live API allows only the deployed origins (CORS), and the design-review
// agent cannot script network routes. This is a real HTTP server, so anything can drive it.
// NOTHING here can reach a kiosk: commands are recorded and SIMULATED (a "start port" flips
// that port's relay in the next telemetry frame; nothing leaves this process).
//
// It simulates ONE live kiosk (id 1) that emits a frame every ~4 s, plus an offline kiosk (3)
// and a never-seen one (4). Every write is printed to stdout as `WRITE <method> <path> <body>`.
// Extend FIXTURES per page as the redo proceeds; keep the shapes identical to client/web_console/lib/api.ts.

import http from "node:http";

const PORT = 3199;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

const kiosks = [
  { id: 1, name: "Kiosk-001", location: "UC Lapu-Lapu and Mandaue campus, main gate", status: "online", bin_level: 88, api_key: "ec_test_NOT-A-REAL-KEY_7f3a91c2d4e6" },
  { id: 2, name: "Kiosk-002", location: "Library", status: "online", bin_level: 40, api_key: "ec_test_other" },
  { id: 3, name: "Kiosk-003 (Staging)", location: "Engineering annex", status: "offline", bin_level: null, api_key: "ec_test_third", seenMinAgo: 190 },
  { id: 4, name: "Kiosk-004", location: "", status: "online", bin_level: null },
];
const lastSeen = { 1: Date.now(), 2: Date.now(), 3: Date.now() - 190 * 60000, 4: null };

// The server's real vocabulary (server/server_main/src/routes/admin.ts GET /alerts): type "offline" |
// "bin_full", severity "high" | "critical" | "medium", and wording exactly as the server writes it.
let alertSet = "mixed";
const offAlert = (id, name, min) => ({ type: "offline", kiosk_id: id, kiosk_name: name, message: `Kiosk "${name}" has been offline for more than 2 minutes`, severity: "high", timestamp: ago(min) });
const binAlert = (id, name, pct, min, severity) => ({ type: "bin_full", kiosk_id: id, kiosk_name: name, message: `Kiosk "${name}" bin level is at ${pct}%`, severity, timestamp: ago(min) });
const ALERTS = {
  mixed: [offAlert(3, "Kiosk-003 (Staging)", 190), offAlert(4, "Kiosk-004", 5000), binAlert(1, "Kiosk-001", 88, 0.1, "medium")],
  many: [binAlert(2, "Kiosk-002", 97, 0.3, "critical"), offAlert(3, "Kiosk-003 (Staging)", 190), offAlert(4, "Kiosk-004", 5000), binAlert(1, "Kiosk-001", 88, 0.1, "medium"),
    binAlert(3, "Kiosk-003 (Staging)", 84, 190, "medium"), { type: "overcurrent", kiosk_id: 1, kiosk_name: "Kiosk-001", message: "Port 4 tripped: 16.2 A", severity: "critical", timestamp: ago(3) }],
  clear: [],
};

const SESSION_USERS = [
  { name: "Ada Reyes", email: "ada@ecocharge.example" },
  { name: "Marco Dizon", email: "marco.d@ecocharge.example" },
  { name: "Liza Santos", email: "liza.santos@ecocharge.example" },
  null, // a session whose user join failed - the "User #id" fallback
];
const SESSION_KIOSKS = [{ name: "Kiosk-001" }, { name: "Kiosk-002" }, null];
const SESSIONS = Array.from({ length: 22 }, (_, i) => {
  const active = i < 2;
  const startedMin = 5 + i * 53;

  return {
    id: 200 - i,
    user_id: (i % SESSION_USERS.length) + 1,
    kiosk_id: (i % SESSION_KIOSKS.length) + 1,
    started_at: ago(startedMin),
    ended_at: active ? null : ago(startedMin - (10 + (i % 6) * 15)),
    user: SESSION_USERS[i % SESSION_USERS.length],
    kiosk: SESSION_KIOSKS[i % SESSION_KIOSKS.length],
  };
});

const BRANDS = ["Absolute", "Wilkins", "Nature Spring", "Summit", ""]; // "" - a brand the classifier didn't read
const CONDITIONS = ["perfect", "perfect", "imperfect", "perfect", null]; // null - not judged (kiosk.ts allows it)
const DEPOSITS_ALL = Array.from({ length: 34 }, (_, i) => ({
  id: 900 - i,
  session_id: 200 - (i % 22),
  brand: BRANDS[i % BRANDS.length],
  volume_ml: [500, 500, 1000, 350, 1500][i % 5],
  condition: CONDITIONS[i % CONDITIONS.length],
  confidence: [0.97, 0.61, 0.88, 0.99, 0.72][i % 5],
  credits_awarded: [2, 2, 4, 1, 6][i % 5],
  timestamp: ago(5 + i * 37),
}));
const DEPOSITS_PAGE_SIZE = 15;

// Deliberately > one page at the mock's own page size (20), to exercise the
// real bug found 2026-09-22: the OLD ml-review page called `.items` and
// dropped every row past page 1 on the floor with no sign anything was
// missing. Confidence is always < 0.70 - every row here belongs in the queue.
const ML_REVIEW_ALL = Array.from({ length: 47 }, (_, i) => ({
  id: 990 - i,
  session_id: 200 - (i % 22),
  brand: BRANDS[i % BRANDS.length],
  volume_ml: [500, 500, 1000, 350, 1500][i % 5],
  condition: CONDITIONS[i % CONDITIONS.length],
  confidence: [0.3, 0.55, 0.68, 0.42, 0.61][i % 5],
  credits_awarded: [1, 1, 2, 1, 2][i % 5],
  timestamp: ago(2 + i * 19),
}));
const ML_REVIEW_PAGE_SIZE = 20;

const CHARGE_USERS = [
  { name: "Ada Reyes", email: "ada@ecocharge.example" },
  { name: "Marco Dizon", email: "marco.d@ecocharge.example" },
  { name: "Liza Santos", email: "liza.santos@ecocharge.example" },
  null,
];
const CHARGE_KIOSKS = [{ name: "Kiosk-001" }, { name: "Kiosk-002" }, null];
const CHARGE_STATUSES = ["completed", "completed", "active", "interrupted", "error"];
const CHARGING_ALL = Array.from({ length: 28 }, (_, i) => {
  const status = CHARGE_STATUSES[i % CHARGE_STATUSES.length];
  const startedMin = 8 + i * 41;

  return {
    id: 500 - i,
    user_id: (i % CHARGE_USERS.length) + 1,
    kiosk_id: (i % CHARGE_KIOSKS.length) + 1,
    port_number: (i % 4) + 1,
    credits_used: [2, 4, 6, 1, 3][i % 5],
    duration_seconds: status === "active" ? 0 : [600, 1500, 2700, 300, 900][i % 5],
    watt_snapshot: 214.6,
    status,
    started_at: ago(startedMin),
    ended_at: status === "active" ? null : ago(startedMin - 12),
    user: CHARGE_USERS[i % CHARGE_USERS.length],
    kiosk: CHARGE_KIOSKS[i % CHARGE_KIOSKS.length],
  };
});

const TXN_USERS = [
  { name: "Ada Reyes", email: "ada@ecocharge.example" },
  { name: "Marco Dizon", email: "marco.d@ecocharge.example" },
  { name: "Liza Santos", email: "liza.santos@ecocharge.example" },
  null,
];
const TXN_REF_TYPES = ["bottle_deposit", "bottle_deposit", "charging_session", "charging_refund", null];
const TRANSACTIONS_ALL = Array.from({ length: 26 }, (_, i) => {
  const earn = i % 3 !== 2; // mostly earns, some spends
  const amount = [1, 2, 4, 6, 3][i % 5];

  return {
    id: 700 - i,
    user_id: (i % TXN_USERS.length) + 1,
    type: earn ? "EARN" : "SPEND",
    amount,
    balance_after: 20 + ((i * 3) % 40),
    ref_type: earn ? TXN_REF_TYPES[i % 3] : "charging_session",
    ref_id: 1000 + i,
    timestamp: ago(4 + i * 33),
    user: TXN_USERS[i % TXN_USERS.length],
  };
});

const USERS_ALL = [
  { id: 1, name: "Ada Reyes", email: "ada@ecocharge.example", phone: "+63 917 000 0001", credit_balance: 24, is_admin: true, created_at: ago(60 * 24 * 40) },
  { id: 2, name: "Marco Dizon", email: "marco.d@ecocharge.example", credit_balance: 8, is_admin: false, created_at: ago(60 * 24 * 25) },
  { id: 3, name: "Liza Santos", email: "liza.santos@ecocharge.example", credit_balance: 0, is_admin: false, created_at: ago(60 * 24 * 10) },
  { id: 4, name: "Paolo Cruz", email: "paolo@ecocharge.example", credit_balance: 15, is_admin: false, created_at: ago(60 * 24 * 3) },
];

const paginate = (all, page, size) => {
  const p = Math.max(1, Number(page) || 1);

  return {
    items: all.slice((p - 1) * size, p * size),
    total: all.length,
    pages: Math.max(1, Math.ceil(all.length / size)),
    page: p,
  };
};

const commands = [
  { id: 12, command_type: "activate_port", payload: { port: 2, duration_seconds: 900 }, status: "ACKED", created_at: ago(3), acked_at: ago(3) },
  { id: 11, command_type: "reject_bottle", payload: {}, status: "FAILED", created_at: ago(40) },
  { id: 10, command_type: "ping", payload: {}, status: "PENDING", created_at: ago(0.2) },
  { id: 9, command_type: "open_conveyor", payload: {}, status: "EXPIRED", created_at: ago(700) },
];
let nextCommandId = 100;

// the simulated kiosk's relays: port -> on?
const relays = { 1: false, 2: true, 3: false, 4: true };
let seq = 1;

const frame = () => ({
  type: "telemetry", kioskId: 1, fsmState: "awaiting_approval", bottleAtEntrance: true, binLevel: 88, binStatus: "ok",
  ultrasonic: { entrance_cm: 483.2, bin_top_cm: 400, bin_bot_cm: 61.4 },
  ultrasonicFault: { entrance: "ok", bin_top: "no_echo_start", bin_bot: "ok", idle_high: "0,0,0/20" },
  sensorLink: true,
  portData: [1, 2, 3, 4].map((p) => ({
    port: p, relay_on: relays[p],
    voltage: relays[p] ? 219 + Math.random() : 0.4, current: relays[p] ? (p === 4 ? 16.2 : 1.1) : 0.02,
    ...(relays[p] ? { watts: p === 4 ? 3500 : 214.6 } : {}),
    ...(p === 4 ? { overcurrent: true } : {}), ...(p === 3 ? { welded_relay_suspected: true } : {}),
  })),
  portStatus: [1, 2, 3, 4].map((p) => ({
    port: p, available: !relays[p], relay_on: relays[p], watts: relays[p] ? 214.6 : 0, voltage_valid: relays[p],
    remaining_seconds: relays[p] ? 840 : null, elapsed_seconds: relays[p] ? 60 : null,
    ...(p === 2 ? { device_class: "laptop", device_label: "Laptop", energy_wh: 3.2, energy_budget_wh: 60, metering: "enforced" } : {}),
    ...(p === 3 ? { metering: "untrusted" } : {}), ...(p === 4 ? { device_class: "unsupported", device_label: "Unsupported device", metering: "monitoring" } : {}),
  })),
});

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const send = (res, body, status = 200) => { res.writeHead(status, { ...cors, "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch { ok({}); } }); });
const write = (m, p, b) => console.log(`WRITE ${m} ${p} ${b === undefined ? "" : JSON.stringify(b)}`);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (path === "/health") return send(res, { status: "ok", ts: new Date().toISOString() });

  if (path === "/api/admin/events") {
    // Long-poll: the first call answers at once with the current frame; later calls wait ~4 s.
    const first = url.searchParams.get("after") === "-1";
    if (!first) await new Promise((r) => setTimeout(r, 4000));
    lastSeen[1] = Date.now();
    seq += 1;
    return send(res, { seq, events: [frame()] });
  }
  // Which alert scenario the page sees. Switch it by opening GET /__mock/alerts?set=clear|mixed|many|failed
  // (the reviewer's browser can do that; a script route cannot be shared with it).
  if (path === "/__mock/alerts") {
    alertSet = url.searchParams.get("set") ?? "mixed";
    return send(res, { alertSet });
  }
  if (path === "/api/admin/alerts") {
    if (alertSet === "failed") return send(res, { error: "boom" }, 500);
    return send(res, ALERTS[alertSet] ?? ALERTS.mixed);
  }
  const cmdList = path.match(/^\/api\/admin\/kiosks\/(\d+)\/commands$/);
  if (cmdList) return send(res, commands);
  const cmdPost = path.match(/^\/api\/admin\/kiosks\/(\d+)\/command$/);
  if (cmdPost && req.method === "POST") {
    const body = await readBody(req);
    write("POST", path, body);
    const c = { id: nextCommandId++, command_type: body.command_type, payload: body.payload ?? {}, status: "PENDING", created_at: new Date().toISOString() };
    commands.unshift(c);
    // simulate the kiosk: it acknowledges after 2 s and the relay follows
    setTimeout(() => {
      c.status = "ACKED"; c.acked_at = new Date().toISOString();
      if (body.command_type === "activate_port") relays[body.payload.port] = true;
      if (body.command_type === "deactivate_port") relays[body.payload.port] = false;
    }, 2000);
    return send(res, { command_id: c.id, command_type: c.command_type, queued: true });
  }
  const one = path.match(/^\/api\/admin\/kiosks\/(\d+)$/);
  if (one && req.method === "PUT") {
    const body = await readBody(req); write("PUT", path, body);
    const k = kiosks.find((x) => x.id === Number(one[1]));
    if (k) Object.assign(k, body);
    return send(res, k ?? {});
  }
  if (one && req.method === "DELETE") {
    write("DELETE", path);
    const i = kiosks.findIndex((x) => x.id === Number(one[1]));
    if (i >= 0) kiosks.splice(i, 1);
    return send(res, { deleted: true });
  }
  if (path === "/api/admin/kiosks") {
    return send(res, kiosks.map((k) => ({ ...k, last_seen_at: lastSeen[k.id] ? new Date(lastSeen[k.id]).toISOString() : null })));
  }
  if (path === "/api/admin/sessions") return send(res, SESSIONS);
  if (path === "/api/admin/deposits") {
    return send(res, paginate(DEPOSITS_ALL, url.searchParams.get("page"), DEPOSITS_PAGE_SIZE));
  }
  if (path === "/api/admin/charging") {
    const statusFilter = url.searchParams.get("status");
    const set = statusFilter ? CHARGING_ALL.filter((c) => c.status === statusFilter) : CHARGING_ALL;

    return send(res, paginate(set, url.searchParams.get("page"), 15));
  }
  if (path === "/api/admin/transactions") {
    return send(res, paginate(TRANSACTIONS_ALL, url.searchParams.get("page"), 15));
  }
  if (path === "/api/admin/users") return send(res, USERS_ALL);
  if (path === "/api/admin/ml-review") {
    return send(res, paginate(ML_REVIEW_ALL, url.searchParams.get("page"), ML_REVIEW_PAGE_SIZE));
  }
  return send(res, { items: [], total: 0, pages: 1, page: 1 });
}).listen(PORT, "127.0.0.1", () => console.log(`ui-mock-api on http://127.0.0.1:${PORT}`));

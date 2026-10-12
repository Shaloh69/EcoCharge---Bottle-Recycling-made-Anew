/**
 * Temporary kiosk accounts (prompt 19, 2026-10-03), end to end against the
 * real Express app and the isolated `ecocharge_test` database (setup.ts
 * refuses anything else).
 *
 * Covers the four integration cases prompt 19 lists, plus the properties the
 * routes are responsible for: one account per person, one answer for unknown
 * / wrong / expired, lockout, and the kiosk-side claim (D3).
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import prisma from "../prisma";
import { _resetGuestLockouts } from "../routes/guest";
import { GUEST_EXPIRY_MS, expireGuestAccounts } from "../services/guestAccountService";
import { _resetDataset, _setLive } from "../services/datasetService";

const app = createApp();
const runId = Date.now();
const DEVICE_KEY = `test-guest-device-${runId}`;

let kioskId: number;

beforeAll(async () => {
  const kiosk = await prisma.kiosk.create({
    data: {
      name: `Guest-Test-Kiosk-${runId}`,
      location: "Integration test (guest accounts)",
      apiKey: DEVICE_KEY,
      status: "online",
      lastSeenAt: new Date(),
    },
  });

  kioskId = kiosk.id;
});

// Every request here comes from one IP, which would otherwise spend the
// per-IP wrong-PIN budget across tests.
beforeEach(() => _resetGuestLockouts());

type Created = {
  access_token: string;
  session_id: number;
  guest_number: string;
  pin: string;
  user: { id: number; credit_balance: number; is_guest: boolean };
};

async function createGuest(): Promise<Created> {
  const res = await request(app).post("/api/guest/create").send({ kiosk_id: kioskId });

  expect(res.status).toBe(201);
  expect(res.headers["cache-control"]).toBe("no-store");

  return res.body as Created;
}

async function signIn(guest_number: string, pin: string) {
  return request(app)
    .post("/api/guest/sign-in")
    .send({ kiosk_id: kioskId, guest_number, pin });
}

async function registerUser(tag: string) {
  const res = await request(app)
    .post("/api/auth/register")
    .send({
      name: `Guest-claim ${tag}`,
      email: `guest-${tag}-${runId}@test.local`,
      password: "TestPassword123!",
    });

  expect(res.status).toBe(201);

  return res.body as { access_token: string; user: { id: number } };
}

/** One bottle through the real path: approve, then the bin confirms it. */
async function deposit(token: string, sessionId: number, volume_ml: number) {
  const approve = await request(app)
    .post("/api/kiosk/bottle/approve")
    .set("Authorization", `Bearer ${token}`)
    .send({ session_id: sessionId, volume_ml, confidence: 0.9, condition: "perfect" });

  expect(approve.status).toBe(201);
  const bin = await request(app)
    .post("/api/devices/telemetry")
    .set("Authorization", `Bearer ${DEVICE_KEY}`)
    .send({ bottle_at_entrance: false, bottle_in_bin: true, fsm_state: "confirming", bin_level: 10 });

  expect(bin.status).toBe(200);
}

const balance = async (userId: number) =>
  (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).creditBalance;

describe("create -> sign in -> deposit -> charge -> claim", () => {
  it("runs the whole life of one temporary account", async () => {
    const g = await createGuest();

    expect(g.guest_number).toMatch(/^\d{5}$/);
    expect(g.pin).toMatch(/^\d{6}$/);
    expect(g.user.is_guest).toBe(true);

    // The PIN is stored hashed, never in the clear.
    const row = await prisma.guestAccount.findUniqueOrThrow({ where: { userId: g.user.id } });

    expect(row.pinHash).not.toContain(g.pin);

    // The creation screen's token works for the visit...
    const credits = await request(app)
      .get("/api/users/me/credits")
      .set("Authorization", `Bearer ${g.access_token}`);

    expect(credits.status).toBe(200);
    expect(credits.body.credit_balance).toBe(0);

    // ...and a later visit signs in with the number and PIN.
    const s = await signIn(g.guest_number, g.pin);

    expect(s.status).toBe(200);
    expect(s.body.user.guest_number).toBe(g.guest_number);
    const tok = s.body.access_token as string;
    const sid = s.body.session_id as number;

    // Credits work exactly like a normal account's (Table 2.3: 1 L earns 5,
    // 190 mL earns a half point).
    await deposit(tok, sid, 1000);
    await deposit(tok, sid, 190);
    expect(await balance(g.user.id)).toBe(5.5);

    const start = await request(app)
      .post("/api/charging/start")
      .set("Authorization", `Bearer ${tok}`)
      .send({ kiosk_id: kioskId, port_number: 2, credits: 2 });

    expect(start.status).toBe(201);
    expect(start.body.new_balance).toBe(3.5);

    // Later, in the app: the person registers and saves the guest account.
    const owner = await registerUser("life");
    const claim = await request(app)
      .post("/api/guest/claim")
      .set("Authorization", `Bearer ${owner.access_token}`)
      .send({ guest_number: g.guest_number, pin: g.pin });

    expect(claim.status).toBe(200);
    expect(claim.body.moved).toBe(3.5);
    expect(claim.body.new_balance).toBe(3.5);
    expect(await balance(g.user.id)).toBe(0);
    expect(await balance(owner.user.id)).toBe(3.5);

    // Both sides are in the ledger, each pointing at the other.
    const moves = await prisma.creditTransaction.findMany({
      where: { refType: "guest_claim", userId: { in: [g.user.id, owner.user.id] } },
    });

    expect(moves).toHaveLength(2);
    expect(moves.find((t) => t.userId === g.user.id)).toMatchObject({
      type: "SPEND", amount: 3.5, balanceAfter: 0, refId: owner.user.id,
    });
    expect(moves.find((t) => t.userId === owner.user.id)).toMatchObject({
      type: "EARN", amount: 3.5, balanceAfter: 3.5, refId: g.user.id,
    });

    // The account is closed: its number no longer signs in, and the kiosk
    // token it held died with its sessions.
    expect((await signIn(g.guest_number, g.pin)).status).toBe(401);
    const dead = await request(app)
      .get("/api/users/me/credits")
      .set("Authorization", `Bearer ${tok}`);

    expect(dead.status).toBe(401);
    const closed = await prisma.guestAccount.findUniqueOrThrow({ where: { userId: g.user.id } });

    expect(closed).toMatchObject({
      status: "claimed", guestNumber: null, claimedByUserId: owner.user.id, closedCredits: 3.5,
    });
  });

  it("gives every person their own account, never a shared one", async () => {
    const a = await createGuest();
    const b = await createGuest();

    expect(a.user.id).not.toBe(b.user.id);
    expect(a.guest_number).not.toBe(b.guest_number);
    const shared = await prisma.user.findUnique({ where: { email: "guest@kiosk.local" } });

    expect([a.user.id, b.user.id]).not.toContain(shared?.id);
  });
});

describe("two claims at once", () => {
  it("award once", async () => {
    const g = await createGuest();

    await deposit(g.access_token, g.session_id, 1000);
    const owner = await registerUser("race");
    const claim = () =>
      request(app)
        .post("/api/guest/claim")
        .set("Authorization", `Bearer ${owner.access_token}`)
        .send({ guest_number: g.guest_number, pin: g.pin });
    const results = await Promise.all([claim(), claim(), claim()]);
    const ok = results.filter((r) => r.status === 200);

    expect(ok).toHaveLength(1);
    // The losers either lost the conditional update (409) or arrived after the
    // number was freed (401); none moved anything.
    for (const r of results) expect([200, 401, 409]).toContain(r.status);
    expect(await balance(owner.user.id)).toBe(5);
    expect(await balance(g.user.id)).toBe(0);
    const earns = await prisma.creditTransaction.count({
      where: { userId: owner.user.id, refType: "guest_claim" },
    });

    expect(earns).toBe(1);
  });
});

describe("expiry (D2) and the single 'no match' answer", () => {
  it("refuses an expired account exactly as it refuses a wrong PIN or unknown number", async () => {
    const g = await createGuest();

    await deposit(g.access_token, g.session_id, 500);
    await prisma.guestAccount.update({
      where: { userId: g.user.id },
      data: { lastActiveAt: new Date(Date.now() - GUEST_EXPIRY_MS - 60_000) },
    });

    const expired = await signIn(g.guest_number, g.pin);
    const wrong = await signIn(g.guest_number, g.pin === "000000" ? "000001" : "000000");
    // Not a live number: freed numbers are null, so this one cannot exist.
    const unknownNumber = g.guest_number === "10000" ? "10001" : "10000";
    const live = await prisma.guestAccount.findUnique({ where: { guestNumber: unknownNumber } });
    const unknown = live ? null : await signIn(unknownNumber, "123456");

    expect(expired.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(expired.body);
    if (unknown) {
      expect(unknown.status).toBe(401);
      expect(unknown.body).toEqual(expired.body);
    }

    // The sweep closes it, forfeits the balance in the ledger, frees the number.
    expect(await expireGuestAccounts()).toBeGreaterThanOrEqual(1);
    const row = await prisma.guestAccount.findUniqueOrThrow({ where: { userId: g.user.id } });

    expect(row).toMatchObject({ status: "expired", guestNumber: null, closedCredits: 3 });
    expect(await balance(g.user.id)).toBe(0);
    const lost = await prisma.creditTransaction.findFirst({
      where: { userId: g.user.id, refType: "guest_expired" },
    });

    expect(lost).toMatchObject({ type: "SPEND", amount: 3, balanceAfter: 0 });
    // And it cannot be claimed any more either.
    const owner = await registerUser("expired");
    const claim = await request(app)
      .post("/api/guest/claim")
      .set("Authorization", `Bearer ${owner.access_token}`)
      .send({ guest_number: g.guest_number, pin: g.pin });

    expect(claim.status).toBe(401);
  });

  it("locks a number after five wrong PINs, even against the right one", async () => {
    const g = await createGuest();
    const wrongPin = g.pin === "000000" ? "000001" : "000000";

    for (let i = 0; i < 5; i++) expect((await signIn(g.guest_number, wrongPin)).status).toBe(401);
    const locked = await signIn(g.guest_number, g.pin);

    expect(locked.status).toBe(429);
    expect(locked.body.error).toBe("too_many_tries");
    expect(locked.body.retry_after_seconds).toBeGreaterThan(0);
  });
});

describe("a guest's kiosk token dies with its session", () => {
  it("is refused once the visit ends", async () => {
    const g = await createGuest();
    const s = await signIn(g.guest_number, g.pin);
    const auth = { Authorization: `Bearer ${s.body.access_token}` };

    expect((await request(app).get("/api/users/me/credits").set(auth)).status).toBe(200);
    const end = await request(app).delete(`/api/kiosk/sessions/${s.body.session_id}`).set(auth);

    expect(end.status).toBe(200);
    expect((await request(app).get("/api/users/me/credits").set(auth)).status).toBe(401);
  });

  it("is never accepted by the password login", async () => {
    const g = await createGuest();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: g.user.id } });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: u.email, password: g.pin });

    expect(res.status).toBe(401);
  });
});

describe("saving a guest account at the kiosk (D3)", () => {
  it("offers the move after the guest pairs the app, and moves it once", async () => {
    const g = await createGuest();

    await deposit(g.access_token, g.session_id, 1000);

    // The signed-in guest asks for a code to save itself...
    const code = await request(app)
      .post(`/api/kiosk/${kioskId}/pair`)
      .set("Authorization", `Bearer ${g.access_token}`);

    expect(code.status).toBe(200);
    // ...the person scans it with the app...
    const owner = await registerUser("kiosk-offer");
    const link = await request(app)
      .post("/api/kiosk/qr-link")
      .set("Authorization", `Bearer ${owner.access_token}`)
      .send({ session_token: code.body.session_token, kiosk_id: kioskId });

    expect(link.status).toBe(200);
    // ...and the kiosk collects the new session with the offer on it.
    const status = await request(app)
      .get(`/api/kiosk/qr-status?token=${code.body.session_token}`);

    expect(status.body.linked).toBe(true);
    expect(status.body.guest_offer).toEqual({ guest_number: g.guest_number, credits: 5 });

    const take = () =>
      request(app)
        .post("/api/guest/claim-offer")
        .set("Authorization", `Bearer ${status.body.access_token}`);
    const first = await take();

    expect(first.status).toBe(200);
    expect(first.body.moved).toBe(5);
    expect((await take()).status).toBe(404);
    expect(await balance(owner.user.id)).toBe(5);
  });

  it("refuses a code request from a guest token that is no longer live", async () => {
    const g = await createGuest();

    await request(app)
      .delete(`/api/kiosk/sessions/${g.session_id}`)
      .set("Authorization", `Bearer ${g.access_token}`);
    const code = await request(app)
      .post(`/api/kiosk/${kioskId}/pair`)
      .set("Authorization", `Bearer ${g.access_token}`);

    expect(code.status).toBe(401);
  });

  it("will not let one guest account absorb another", async () => {
    const a = await createGuest();
    const b = await createGuest();
    const res = await request(app)
      .post("/api/guest/claim")
      .set("Authorization", `Bearer ${a.access_token}`)
      .send({ guest_number: b.guest_number, pin: b.pin });

    expect(res.status).toBe(403);
  });
});

describe("a kiosk in dataset-gathering mode (2026-10-12)", () => {
  it("opens no new visit: no guest account, no sign-in", async () => {
    const before = await prisma.guestAccount.count();

    _setLive(kioskId, {
      sessionId: 1,
      kioskId,
      startedAt: Date.now(),
      conveyor: false,
      closing: false,
      closingSince: 0,
      lastActivity: Date.now(),
      finishedVideos: new Set(),
      recorderDone: false,
      lastLease: Date.now(),
    });
    try {
      const made = await request(app).post("/api/guest/create").send({ kiosk_id: kioskId });
      const signed = await request(app)
        .post("/api/guest/sign-in")
        .send({ kiosk_id: kioskId, guest_number: "12345", pin: "123456" });

      expect(made.status).toBe(503);
      expect(made.body.error).toBe("dataset_mode");
      expect(signed.status).toBe(503);
      expect(await prisma.guestAccount.count()).toBe(before);
    } finally {
      _resetDataset();
    }
    // And it is only that kiosk, only while the session lasts.
    expect((await request(app).post("/api/guest/create").send({ kiosk_id: kioskId })).status).toBe(201);
  });
});

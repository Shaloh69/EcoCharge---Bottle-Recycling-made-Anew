import { beforeEach, describe, expect, it } from "vitest";

import {
  _pendingCount,
  _resetPairings,
  claimPairing,
  pairingKiosk,
  consumePairing,
  MAX_PENDING_PER_KIOSK,
  PAIRING_TTL_MS,
  startPairing,
} from "./pairingService";

beforeEach(() => _resetPairings());

describe("pairing a phone to a kiosk", () => {
  it("walks the whole flow: show, claim, collect", () => {
    const { code } = startPairing(1);

    expect(consumePairing(code)).toMatchObject({ status: "pending" });
    expect(claimPairing(code, 42, 500)).toEqual({ ok: true, kioskId: 1 });
    expect(consumePairing(code)).toEqual({ status: "claimed", userId: 42, sessionId: 500 });
  });

  it("hands a claimed code over exactly ONCE", () => {
    // A code is briefly visible on a screen in public. Once the kiosk has
    // collected the session, replaying the same code must get nothing.
    const { code } = startPairing(1);

    claimPairing(code, 42, 500);
    expect(consumePairing(code)).toEqual({ status: "claimed", userId: 42, sessionId: 500 });
    expect(consumePairing(code)).toEqual({ status: "unknown" });
  });

  it("leaves an unclaimed code alone, so the kiosk can keep asking", () => {
    const { code } = startPairing(1);

    for (let i = 0; i < 5; i++) {
      expect(consumePairing(code)).toMatchObject({ status: "pending" });
    }
    expect(claimPairing(code, 7, 502)).toEqual({ ok: true, kioskId: 1 });
  });

  it("refuses a second claim, so nobody can take over a kiosk in use", () => {
    const { code } = startPairing(1);

    expect(claimPairing(code, 42, 500)).toEqual({ ok: true, kioskId: 1 });
    expect(claimPairing(code, 99, 501)).toEqual({ ok: false, reason: "already_claimed" });
    // ...and the first claimant is still the one who gets the session.
    expect(consumePairing(code)).toEqual({ status: "claimed", userId: 42, sessionId: 500 });
  });

  it("expires, so an abandoned screen stops being a way in", () => {
    const t0 = 1_000_000;
    const { code } = startPairing(1, t0);
    const after = t0 + PAIRING_TTL_MS + 1;

    // "unknown", not "expired": an expired code must not be distinguishable
    // from one that never existed, or the endpoint becomes an oracle.
    expect(claimPairing(code, 42, 500, after)).toEqual({ ok: false, reason: "unknown" });
    expect(consumePairing(code, after)).toEqual({ status: "unknown" });
  });

  it("does not leak expired codes into memory", () => {
    const t0 = 1_000_000;

    for (let i = 0; i < 5; i++) startPairing(1, t0);
    expect(_pendingCount()).toBe(5);
    startPairing(1, t0 + PAIRING_TTL_MS + 1);
    expect(_pendingCount()).toBe(1);
  });

  it("caps outstanding codes per kiosk but always yields a working one", () => {
    // A kiosk stuck in a reload loop must not grow the map without bound, and
    // the screen in front of a real person must still work.
    const codes: string[] = [];

    for (let i = 0; i < MAX_PENDING_PER_KIOSK + 5; i++) codes.push(startPairing(1).code);
    expect(_pendingCount()).toBeLessThanOrEqual(MAX_PENDING_PER_KIOSK);

    const newest = codes[codes.length - 1];

    expect(claimPairing(newest, 42, 500)).toEqual({ ok: true, kioskId: 1 });
  });

  it("keeps kiosks separate", () => {
    const a = startPairing(1);
    const b = startPairing(2);

    expect(claimPairing(a.code, 42, 500)).toEqual({ ok: true, kioskId: 1 });
    expect(claimPairing(b.code, 42, 501)).toEqual({ ok: true, kioskId: 2 });
  });

  it("issues unguessable, unique codes", () => {
    const seen = new Set<string>();

    for (let i = 0; i < 200; i++) {
      const { code } = startPairing(1);

      expect(code).toMatch(/^[0-9a-f]{32}$/); // 128 bits
      seen.add(code);
    }
    expect(seen.size).toBe(200);
  });

  it("says nothing useful about a code that never existed", () => {
    expect(consumePairing("deadbeef")).toEqual({ status: "unknown" });
    expect(claimPairing("deadbeef", 1, 500)).toEqual({ ok: false, reason: "unknown" });
  });
});

describe("looking up a code without consuming it", () => {
  it("names the kiosk, and leaves the code usable", () => {
    const { code } = startPairing(3);

    expect(pairingKiosk(code)).toBe(3);
    expect(pairingKiosk(code)).toBe(3); // still there
    expect(claimPairing(code, 42, 500)).toEqual({ ok: true, kioskId: 3 });
  });

  it("returns null for a code that does not exist", () => {
    expect(pairingKiosk("nope")).toBeNull();
  });
});

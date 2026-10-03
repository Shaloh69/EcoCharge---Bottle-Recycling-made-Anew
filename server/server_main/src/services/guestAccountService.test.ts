import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import prisma from "../prisma";
import { roundToHalf } from "./creditService";
import {
  FailureTracker,
  GUEST_EXPIRY_MS,
  GUEST_NUMBER_RE,
  NO_FAILS,
  OFFER_TTL_MS,
  PIN_LOCK_BASE_MS,
  PIN_LOCK_MAX_MS,
  PIN_MAX_FAILS,
  PIN_RE,
  _resetOffers,
  checkPin,
  claimAmount,
  createGuestAccount,
  expiresAt,
  generateGuestNumber,
  generatePin,
  hashPin,
  isExpired,
  isLocked,
  lockDurationMs,
  putClaimOffer,
  registerFailure,
  takeClaimOffer,
} from "./guestAccountService";

afterEach(() => {
  vi.restoreAllMocks();
  _resetOffers();
});

describe("generating the guest number and PIN (D1)", () => {
  it("asks for a 5-digit number and a 6-digit PIN from the given source", () => {
    const seen: Array<[number, number]> = [];
    const rand = (min: number, max: number) => {
      seen.push([min, max]);

      return min;
    };

    expect(generateGuestNumber(rand)).toBe("10000");
    expect(generatePin(rand)).toBe("000000");
    expect(seen).toEqual([
      [10_000, 100_000],
      [0, 1_000_000],
    ]);
  });

  it("keeps a PIN's leading zeros", () => {
    expect(generatePin(() => 42)).toBe("000042");
    expect(generatePin(() => 999_999)).toBe("999999");
  });

  it("draws from the CSPRNG by default, never Math.random", () => {
    const csprng = vi.spyOn(crypto, "randomInt");
    const weak = vi.spyOn(Math, "random");

    generateGuestNumber();
    generatePin();

    expect(csprng).toHaveBeenCalledTimes(2);
    expect(weak).not.toHaveBeenCalled();
  });

  it("produces well-formed, well-spread values", () => {
    const pins = new Set<string>();
    const numbers = new Set<string>();

    for (let i = 0; i < 2000; i++) {
      const pin = generatePin();
      const num = generateGuestNumber();

      expect(pin).toMatch(PIN_RE);
      expect(num).toMatch(GUEST_NUMBER_RE);
      pins.add(pin);
      numbers.add(num);
    }
    // 2000 draws from 10^6 collide about twice on average; from 9*10^4 about
    // twenty times. A broken source (a constant, a short cycle) fails hard.
    expect(pins.size).toBeGreaterThan(1980);
    expect(numbers.size).toBeGreaterThan(1900);
  });
});

describe("no two active accounts share a number", () => {
  it("draws a new number when the database reports a collision", async () => {
    const collision = new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002",
      clientVersion: "5.22.0",
    });
    const tried: string[] = [];

    vi.spyOn(prisma.user, "create").mockImplementation(((args: {
      data: { guestAccount: { create: { guestNumber: string } } };
    }) => {
      const n = args.data.guestAccount.create.guestNumber;

      tried.push(n);
      if (tried.length === 1) throw collision;

      return Promise.resolve({
        id: 7,
        guestAccount: { lastActiveAt: new Date(0) },
      });
    }) as never);

    const g = await createGuestAccount(1);

    expect(tried).toHaveLength(2);
    expect(g.guestNumber).toBe(tried[1]);
    expect(g.pin).toMatch(PIN_RE);
  });

  it("does not swallow other database errors", async () => {
    vi.spyOn(prisma.user, "create").mockImplementation((() => {
      throw new Error("connection lost");
    }) as never);

    await expect(createGuestAccount(1)).rejects.toThrow("connection lost");
  });
});

describe("checking a hashed PIN", () => {
  it("stores a bcrypt hash, never the PIN, and checks it", async () => {
    const hash = await hashPin("004213");

    expect(hash).not.toContain("004213");
    expect(hash).toMatch(/^\$2[aby]\$10\$/);
    expect(await checkPin("004213", hash)).toBe(true);
    expect(await checkPin("004214", hash)).toBe(false);
    expect(await checkPin("4213", hash)).toBe(false);
  });
});

describe("lockout counting", () => {
  const t0 = 1_000_000_000;

  it("locks a number on the fifth wrong PIN, not before", () => {
    let s = NO_FAILS;

    for (let i = 1; i < PIN_MAX_FAILS; i++) {
      s = registerFailure(s, t0 + i);
      expect(isLocked(s, t0 + i)).toBe(false);
    }
    s = registerFailure(s, t0 + PIN_MAX_FAILS);
    expect(isLocked(s, t0 + PIN_MAX_FAILS)).toBe(true);
    expect(s.lockedUntil - (t0 + PIN_MAX_FAILS)).toBe(PIN_LOCK_BASE_MS);
  });

  it("doubles the lock each time, up to a day", () => {
    expect(lockDurationMs(1)).toBe(15 * 60 * 1000);
    expect(lockDurationMs(2)).toBe(30 * 60 * 1000);
    expect(lockDurationMs(3)).toBe(60 * 60 * 1000);
    expect(lockDurationMs(20)).toBe(PIN_LOCK_MAX_MS);
  });

  it("keeps doubling after a lock is waited out", () => {
    let s = NO_FAILS;
    let now = t0;

    for (let i = 0; i < PIN_MAX_FAILS; i++) s = registerFailure(s, (now += 1000));
    expect(s.lockouts).toBe(1);
    now = s.lockedUntil + 1000;
    for (let i = 0; i < PIN_MAX_FAILS; i++) s = registerFailure(s, (now += 1000));
    expect(s.lockouts).toBe(2);
    expect(s.lockedUntil - now).toBe(2 * PIN_LOCK_BASE_MS);
  });

  it("forgets a few mistakes after an hour of quiet", () => {
    let s = registerFailure(registerFailure(NO_FAILS, t0), t0 + 1);

    s = registerFailure(s, t0 + 61 * 60 * 1000);
    expect(s.fails).toBe(1);
  });

  it("treats every key alike, so a lock never says whether a number exists", () => {
    const tracker = new FailureTracker();

    for (let i = 0; i < PIN_MAX_FAILS; i++) {
      tracker.fail("11111", t0); // a real number
      tracker.fail("99999", t0); // one nobody holds
    }
    expect(tracker.locked("11111", t0)).toBe(tracker.locked("99999", t0));
    expect(tracker.locked("11111", t0)).toBeGreaterThan(0);
    tracker.reset("11111");
    expect(tracker.locked("11111", t0)).toBe(0);
  });

  it("applies a flat per-kiosk budget when given one", () => {
    const kiosk = new FailureTracker({ maxFails: 20, lockMs: () => 15 * 60 * 1000 });

    for (let i = 0; i < 19; i++) kiosk.fail("1", t0);
    expect(kiosk.locked("1", t0)).toBe(0);
    kiosk.fail("1", t0);
    expect(kiosk.locked("1", t0)).toBe(15 * 60 * 1000);
  });
});

describe("expiry after 30 days unused (D2)", () => {
  const last = new Date("2026-10-03T08:00:00Z");

  it("is open until exactly 30 days after the last sign-in", () => {
    expect(expiresAt(last).toISOString()).toBe("2026-11-02T08:00:00.000Z");
    expect(isExpired(last, new Date(last.getTime() + GUEST_EXPIRY_MS - 1))).toBe(false);
    expect(isExpired(last, new Date(last.getTime() + GUEST_EXPIRY_MS))).toBe(true);
  });
});

describe("the claim maths", () => {
  it("moves the whole balance, never a negative one", () => {
    expect(claimAmount(4.5)).toBe(4.5);
    expect(claimAmount(0.5)).toBe(0.5);
    expect(claimAmount(0)).toBe(0);
    expect(claimAmount(-1)).toBe(0);
  });

  it("keeps half points exact on both sides", () => {
    // Seven 190 mL bottles and one 237 mL bottle, then one 1-point charge.
    let guest = 0;

    for (let i = 0; i < 7; i++) guest += roundToHalf(0.5);
    guest += 1;
    guest -= 1;
    const target = 2.5;
    const moved = claimAmount(guest);

    expect(moved).toBe(3.5);
    expect(guest - moved).toBe(0);
    expect(target + moved).toBe(6);
    expect(Number.isInteger((target + moved) * 2)).toBe(true);
  });
});

describe("the kiosk claim offer (D3)", () => {
  it("is taken once", () => {
    putClaimOffer(10, 77, 0);
    expect(takeClaimOffer(10, 1)).toBe(77);
    expect(takeClaimOffer(10, 2)).toBeNull();
  });

  it("expires", () => {
    putClaimOffer(11, 77, 0);
    expect(takeClaimOffer(11, OFFER_TTL_MS)).toBeNull();
  });
});

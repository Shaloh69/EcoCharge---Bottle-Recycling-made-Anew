import { describe, it, expect, vi, beforeEach } from "vitest";
import jwt from "jsonwebtoken";
import type { Response, NextFunction } from "express";

// Only kiosk tokens touch the database; every other path stays synchronous.
// The database failure is produced outside the spy on purpose: vitest 4
// blames a spy's rejected result on whichever test clears that spy next, even
// though requireAuth handles the rejection (the trace showed next(err) called
// once and no response written).
const findUnique = vi.fn();
let dbDown = false;
vi.mock("../prisma", () => ({
  default: {
    kioskSession: {
      findUnique: (...a: unknown[]) =>
        dbDown ? Promise.reject(new Error("db down")) : findUnique(...a),
    },
  },
}));

import { requireAuth, requireAdmin } from "./auth";
import { config } from "../config";
import type { AuthRequest } from "../types";

// Covers docs/planning/03-revamp-master.md §2 item 4 (unauthenticated kiosk
// read endpoints, fixed 2026-08-10): requireAuth gates every kiosk detail
// route now, including via the ?token= query param the SSE route needs
// (EventSource can't set an Authorization header). This test exists to
// keep both the header and query-param paths — and the reject cases —
// from silently regressing.

function makeReq(opts: {
  authHeader?: string;
  queryToken?: string;
}): AuthRequest {
  return {
    headers: opts.authHeader ? { authorization: opts.authHeader } : {},
    query: opts.queryToken ? { token: opts.queryToken } : {},
  } as unknown as AuthRequest;
}

function makeRes(): Response {
  const res = {} as Response;
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function sign(payload: object) {
  return jwt.sign(payload, config.JWT_SECRET, { expiresIn: "1h" });
}

describe("requireAuth", () => {
  it("rejects with 401 when no token is present at all", () => {
    const req = makeReq({});
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects with 401 on a malformed/invalid token", () => {
    const req = makeReq({ authHeader: "Bearer not-a-real-jwt" });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("accepts a valid token via the Authorization header and sets userId/isAdmin", () => {
    const token = sign({ sub: "42", isAdmin: false });
    const req = makeReq({ authHeader: `Bearer ${token}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.userId).toBe(42);
    expect(req.isAdmin).toBe(false);
  });

  it("accepts a valid token via ?token= query param (the SSE/EventSource path)", () => {
    const token = sign({ sub: "7", isAdmin: false });
    const req = makeReq({ queryToken: token });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.userId).toBe(7);
  });

  it("rejects an expired token", () => {
    const expired = jwt.sign({ sub: "1" }, config.JWT_SECRET, {
      expiresIn: -10,
    });
    const req = makeReq({ authHeader: `Bearer ${expired}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

// 2026-09-19: a refresh token is signed with the same secret and used to pass
// here as a 30-day access token.
describe("requireAuth - refresh tokens", () => {
  it("rejects a refresh token used as an access token", () => {
    const token = sign({ sub: "9", type: "refresh" });
    const req = makeReq({ authHeader: `Bearer ${token}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

// Brief 16 §11b K2: the kiosk screen's token must die with its kiosk session,
// so the next person at the machine cannot inherit it.
describe("requireAuth - kiosk tokens (ksid)", () => {
  beforeEach(() => {
    findUnique.mockReset();
    dbDown = false;
  });

  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("accepts a kiosk token while its session is open", async () => {
    findUnique.mockResolvedValue({ userId: 12, endedAt: null });
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12", ksid: 80 })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    await settle();
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 80 } }),
    );
    expect(next).toHaveBeenCalledOnce();
    expect(req.userId).toBe(12);
  });

  it("rejects a kiosk token once its session has ended", async () => {
    findUnique.mockResolvedValue({ userId: 12, endedAt: new Date() });
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12", ksid: 80 })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    await settle();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "session ended" });
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a kiosk token whose session belongs to someone else", async () => {
    findUnique.mockResolvedValue({ userId: 99, endedAt: null });
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12", ksid: 80 })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    await settle();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a kiosk token whose session does not exist", async () => {
    findUnique.mockResolvedValue(null);
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12", ksid: 80 })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    await settle();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("never grants admin through a kiosk token, even one claiming it", async () => {
    findUnique.mockResolvedValue({ userId: 1, endedAt: null });
    const token = sign({ sub: "1", isAdmin: true, ksid: 81 });
    const req = makeReq({ authHeader: `Bearer ${token}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAdmin(req, res, next);
    await settle();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes a database failure to the error handler instead of letting it through", async () => {
    dbDown = true;
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12", ksid: 80 })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    await settle();
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });

  it("does not query the database for an ordinary (phone) token", () => {
    const req = makeReq({ authHeader: `Bearer ${sign({ sub: "12" })}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAuth(req, res, next);
    expect(findUnique).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("requireAdmin", () => {
  it("rejects with 403 for a valid but non-admin token", () => {
    const token = sign({ sub: "5", isAdmin: false });
    const req = makeReq({ authHeader: `Bearer ${token}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAdmin(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows a valid admin token through", () => {
    const token = sign({ sub: "1", isAdmin: true });
    const req = makeReq({ authHeader: `Bearer ${token}` });
    const res = makeRes();
    const next = vi.fn() as unknown as NextFunction;
    requireAdmin(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
});

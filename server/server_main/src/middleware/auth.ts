import { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../prisma";
import { config } from "../config";
import { AuthRequest } from "../types";

interface TokenPayload {
  sub: string;
  isAdmin?: boolean;
  /** "refresh" on the 30-day token that only POST /auth/refresh accepts. */
  type?: string;
  /**
   * Kiosk session id. Present only on tokens handed to the kiosk SCREEN by
   * GET /api/kiosk/qr-status, and it binds the token to that session.
   */
  ksid?: number;
}

/**
 * True while a kiosk token's session is still open and still belongs to the
 * token's user.
 *
 * Added 2026-09-19 (brief 16 §11b K2). The kiosk used to receive an ordinary
 * user token, and ending the session only stamped `endedAt`. Whoever touched
 * the screen next inherited the last person's session and credits until the
 * token expired. Ending the session now ends the token too.
 */
export async function kioskSessionOpen(sessionId: number, userId: number) {
  const s = await prisma.kioskSession.findUnique({
    where: { id: sessionId },
    select: { userId: true, endedAt: true },
  });
  return s !== null && s.endedAt === null && s.userId === userId;
}

export function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  // Accept token from Authorization header OR ?token= query param (needed for SSE / EventSource)
  const headerToken = (req.headers.authorization ?? "")
    .replace("Bearer ", "")
    .trim();
  const queryToken =
    typeof req.query.token === "string" ? req.query.token.trim() : "";
  const token = headerToken || queryToken;

  if (!token) {
    console.warn(
      `[Auth] 401 NO TOKEN — ${req.method} ${req.path} origin=${req.headers.origin ?? "?"}`,
    );
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET) as TokenPayload;
  } catch (err) {
    const reason = (err as Error).message ?? "unknown";
    console.warn(
      `[Auth] 401 INVALID TOKEN — ${req.method} ${req.path} reason="${reason}" token_prefix="${token.slice(0, 12)}..."`,
    );
    res.status(401).json({ error: "invalid token" });
    return;
  }

  // A refresh token is signed with the same secret, so until 2026-09-19 it
  // passed here as a 30-day access token. It is only for POST /auth/refresh.
  if (payload.type === "refresh") {
    console.warn(
      `[Auth] 401 REFRESH TOKEN USED AS ACCESS — ${req.method} ${req.path}`,
    );
    res.status(401).json({ error: "invalid token type" });
    return;
  }

  req.userId = parseInt(payload.sub);
  req.isAdmin = payload.isAdmin ?? false;

  if (payload.ksid === undefined) {
    next();
    return;
  }

  // A kiosk token never carries admin rights, whoever paired: the screen is
  // a public machine. /qr-status signs it with isAdmin false as well.
  req.isAdmin = false;
  req.kioskSessionId = payload.ksid;
  kioskSessionOpen(payload.ksid, req.userId).then(
    (open) => {
      if (!open) {
        console.warn(
          `[Auth] 401 KIOSK SESSION ENDED — ${req.method} ${req.path} session #${payload.ksid} user #${req.userId}`,
        );
        res.status(401).json({ error: "session ended" });
        return;
      }
      next();
    },
    (err) => next(err),
  );
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  requireAuth(req, res, () => {
    if (!req.isAdmin) {
      res.status(403).json({ error: "admin only" });
      return;
    }
    next();
  });
}

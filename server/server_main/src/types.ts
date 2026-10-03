import { Request } from "express";

export interface AuthRequest extends Request {
  userId?: number;
  isAdmin?: boolean;
  /** Set only for a KIOSK token: the kiosk session it is bound to. */
  kioskSessionId?: number;
}

export interface DeviceRequest extends Request {
  kioskId?: number;
  kiosk?: { id: number; name: string; apiKey: string };
}

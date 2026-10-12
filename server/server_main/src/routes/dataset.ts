import fs from "fs";
import { Router, Request, Response, NextFunction } from "express";
import express from "express";
import { z } from "zod";

import prisma from "../prisma";
import {
  DatasetError,
  appendChunk,
  authorizeUpload,
  claimRecorder,
  finishVideo,
  kioskState,
  recorderDone,
  safeLabel,
  verifyDownload,
  zipFile,
} from "../services/datasetService";
import { binWaitMs } from "../services/conveyorFields";
import { readConveyorValues } from "../services/conveyorConfigService";
import { getSettings, n } from "../services/settingsService";
import { log } from "../logger";

/**
 * The kiosk-facing half of dataset gathering (the admin half is
 * routes/adminDataset.ts). See services/datasetService.ts for the whole design.
 *
 *   GET  /api/dataset/state?kiosk_id=     the screen polls this every few seconds
 *   POST /api/dataset/claim               the screen asks to be the recorder
 *   PUT  /api/dataset/:id/chunk           raw video bytes, bearer = recorder token
 *   POST /api/dataset/:id/finish          one video is complete / the recorder is done
 *   GET  /api/dataset/download/:token     the zip, behind a 5-minute signed link
 *
 * The kiosk has no credentials of its own, so state and claim are public. What
 * they give away is small: whether the kiosk is in dataset mode (the screen
 * would show it anyway), and - to one page at a time - the right to upload to
 * a session that exists only while the admin has it running.
 */
const router = Router();

function bearer(req: Request): string {
  const h = (req.headers.authorization ?? "").trim();

  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

function fail(res: Response, e: unknown, next: NextFunction) {
  if (e instanceof DatasetError) {
    res.status(e.status).json({ error: e.code, message: e.message });

    return;
  }
  next(e);
}

// GET /state
router.get("/state", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const kioskId = parseInt(String(req.query.kiosk_id ?? ""), 10);

    if (!Number.isInteger(kioskId) || kioskId <= 0) {
      res.status(400).json({ error: "kiosk_id required" });

      return;
    }
    const s = await getSettings();
    const st = kioskState(kioskId);

    res.set("Cache-Control", "no-store");
    res.json({
      active: st.active,
      closing: st.closing,
      session_id: st.sessionId,
      segment_s: n(s, "dataset_segment_s"),
      // How long the deposit screen waits for the board's bin verdict. Rides
      // along here because the screen already polls this; see binWaitMs().
      bin_wait_ms: binWaitMs(await readConveyorValues()),
    });
  } catch (e) {
    next(e);
  }
});

const claimBody = z.object({
  kiosk_id: z.number().int().positive(),
  client_id: z.string().min(8).max(64),
});

// POST /claim
router.post("/claim", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const b = claimBody.parse(req.body);
    const c = claimRecorder(b.kiosk_id, b.client_id);

    if (!c) {
      const st = kioskState(b.kiosk_id);

      res.status(st.active ? 409 : 404).json({
        error: st.active ? "recorder_busy" : "not_running",
      });

      return;
    }
    const s = await getSettings();

    log.kiosk(`DATASET CLAIM — session #${c.sessionId} recorder ${b.client_id.slice(0, 8)}…`);
    res.set("Cache-Control", "no-store");
    res.json({
      session_id: c.sessionId,
      upload_token: c.token,
      segment_s: n(s, "dataset_segment_s"),
    });
  } catch (e) {
    next(e);
  }
});

// PUT /:id/chunk?video=N&offset=M
router.put(
  "/:id/chunk",
  express.raw({ type: "*/*", limit: "17mb" }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id, 10);
      const l = authorizeUpload(id, bearer(req));

      if (!l) {
        res.status(401).json({ error: "unauthorized" });

        return;
      }
      const video = parseInt(String(req.query.video ?? ""), 10);
      const offset = parseInt(String(req.query.offset ?? ""), 10);

      if (!Number.isInteger(video) || video < 0 || video > 999 || !Number.isInteger(offset) || offset < 0) {
        res.status(400).json({ error: "bad_query" });

        return;
      }
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: "bad_chunk" });

        return;
      }
      const r = await appendChunk(l, video, offset, req.body);

      // "gap" means the server holds fewer bytes than the recorder thinks it
      // sent; the recorder answers by starting a fresh video file.
      res.status(r.kind === "gap" ? 409 : 200).json({ result: r.kind, size: r.size });
    } catch (e) {
      fail(res, e, next);
    }
  },
);

const finishBody = z.object({
  video: z.number().int().min(0).max(999).optional(),
  done: z.boolean().optional(),
});

// POST /:id/finish
router.post("/:id/finish", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseInt(req.params.id, 10);
    const l = authorizeUpload(id, bearer(req));

    if (!l) {
      res.status(401).json({ error: "unauthorized" });

      return;
    }
    const b = finishBody.parse(req.body ?? {});

    if (b.video !== undefined) await finishVideo(l, b.video);
    if (b.done) recorderDone(l);
    res.json({ ok: true });
  } catch (e) {
    fail(res, e, next);
  }
});

// GET /download/:token
router.get("/download/:token", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = verifyDownload(req.params.token);

    if (id === null) {
      res.status(401).json({ error: "link expired" });

      return;
    }
    const s = await prisma.datasetSession.findUnique({ where: { id } });

    if (!s || s.status !== "ready" || !fs.existsSync(zipFile(id))) {
      res.status(404).json({ error: "not ready" });

      return;
    }
    log.admin(`DATASET DOWNLOAD — session #${id}`);
    res.download(zipFile(id), `ecocharge-dataset-${id}-${safeLabel(s.label)}.zip`);
  } catch (e) {
    next(e);
  }
});

export default router;

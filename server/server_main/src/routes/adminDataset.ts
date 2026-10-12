import fs from "fs";
import { execFile } from "child_process";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";

import prisma from "../prisma";
import { requireAdmin } from "../middleware/auth";
import { AuthRequest } from "../types";
import {
  DatasetError,
  datasetRoot,
  deleteSession,
  enqueueProcessing,
  liveInfo,
  resolveFfmpeg,
  signDownload,
  startSession,
  stopSession,
} from "../services/datasetService";
import {
  CONVEYOR_FIELDS,
  binWaitMs,
  validateConveyor,
} from "../services/conveyorFields";
import {
  appliedOnBoard,
  pushConveyorConfig,
  readConveyorValues,
} from "../services/conveyorConfigService";
import {
  getSettings,
  invalidateSettingsCache,
  n,
} from "../services/settingsService";
import { log } from "../logger";

/**
 * Admin side of dataset gathering and the conveyor configuration.
 *   /api/admin/dataset/*    sessions, start, stop, reprocess, delete, download link
 *   /api/admin/conveyor     the editable belt timings
 */
export const datasetAdminRouter = Router();
export const conveyorAdminRouter = Router();

datasetAdminRouter.use(requireAdmin);
conveyorAdminRouter.use(requireAdmin);

function fail(res: Response, e: unknown, next: NextFunction) {
  if (e instanceof DatasetError) {
    res.status(e.status).json({ error: e.code, message: e.message });

    return;
  }
  next(e);
}

let ffmpegChecked: { at: number; ok: boolean; path: string } | null = null;

async function ffmpegStatus() {
  if (ffmpegChecked && Date.now() - ffmpegChecked.at < 60_000) return ffmpegChecked;
  const p = resolveFfmpeg();
  const ok = await new Promise<boolean>((resolve) => {
    execFile(p, ["-version"], { timeout: 8000, windowsHide: true }, (err) => resolve(!err));
  });

  ffmpegChecked = { at: Date.now(), ok, path: p };

  return ffmpegChecked;
}

async function freeGb(): Promise<number | null> {
  try {
    await fs.promises.mkdir(datasetRoot(), { recursive: true });
    const s = await fs.promises.statfs(datasetRoot());

    return Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10;
  } catch {
    return null;
  }
}

type SessionRow = Awaited<ReturnType<typeof prisma.datasetSession.findMany>>[number];

function sessionJson(s: SessionRow) {
  const end = s.endedAt ?? new Date();

  return {
    id: s.id,
    kiosk_id: s.kioskId,
    label: s.label,
    notes: s.notes,
    fps: s.fps,
    conveyor: s.conveyor,
    status: s.status,
    started_at: s.startedAt,
    ended_at: s.endedAt,
    processed_at: s.processedAt,
    duration_s: Math.max(0, Math.round((end.getTime() - s.startedAt.getTime()) / 1000)),
    video_count: s.videoCount,
    frame_count: s.frameCount,
    video_bytes: s.videoBytes,
    zip_bytes: s.zipBytes,
    error: s.error,
  };
}

// GET /api/admin/dataset
datasetAdminRouter.get("/", async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const [rows, kiosks, ff, free, s] = await Promise.all([
      prisma.datasetSession.findMany({ orderBy: { startedAt: "desc" }, take: 200 }),
      prisma.kiosk.findMany({ select: { id: true, name: true } }),
      ffmpegStatus(),
      freeGb(),
      getSettings(),
    ]);
    const running = rows.find((r) => r.status === "recording") ?? null;
    // Frames and bytes of a session that is still recording come from its
    // video rows, which the uploads keep current.
    let liveBytes = 0;

    if (running) {
      const v = await prisma.datasetVideo.findMany({ where: { sessionId: running.id } });

      liveBytes = v.reduce((a, x) => a + x.bytes, 0);
    }

    res.json({
      kiosks,
      active: running
        ? {
            ...sessionJson(running),
            video_bytes: liveBytes,
            live: liveInfo(running.kioskId),
          }
        : null,
      sessions: rows.map(sessionJson),
      ffmpeg: { ok: ff.ok, path: ff.path },
      free_gb: free,
      defaults: {
        fps: n(s, "dataset_fps"),
        segment_s: n(s, "dataset_segment_s"),
        max_minutes: n(s, "dataset_max_minutes"),
      },
    });
  } catch (e) {
    next(e);
  }
});

const startBody = z.object({
  kiosk_id: z.number().int().positive(),
  label: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(1000).nullish(),
  fps: z.number().min(0.2).max(10).optional(),
  conveyor: z.boolean().optional(),
});

// POST /api/admin/dataset/start
datasetAdminRouter.post("/start", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const b = startBody.parse(req.body);
    const ff = await ffmpegStatus();

    if (!ff.ok) {
      res.status(503).json({
        error: "ffmpeg_missing",
        message: "ffmpeg is not installed on the server, so frames could not be cut. Nothing was started.",
      });

      return;
    }
    const s = await getSettings();
    const session = await startSession({
      kioskId: b.kiosk_id,
      label: b.label,
      notes: b.notes ?? null,
      fps: b.fps ?? n(s, "dataset_fps"),
      conveyor: b.conveyor ?? true,
      adminId: req.userId ?? null,
    });

    res.status(201).json(sessionJson(session));
  } catch (e) {
    fail(res, e, next);
  }
});

const kioskBody = z.object({ kiosk_id: z.number().int().positive() });

// POST /api/admin/dataset/stop
datasetAdminRouter.post("/stop", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const b = kioskBody.parse(req.body);
    const id = await stopSession(b.kiosk_id);

    res.json({ session_id: id, status: "processing" });
  } catch (e) {
    fail(res, e, next);
  }
});

// POST /api/admin/dataset/:id/reprocess - cut the frames again, optionally at another rate
datasetAdminRouter.post("/:id/reprocess", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = parseInt(req.params.id, 10);
    const b = z.object({ fps: z.number().min(0.2).max(10).optional() }).parse(req.body ?? {});
    const s = await prisma.datasetSession.findUnique({ where: { id } });

    if (!s) throw new DatasetError(404, "not_found", "No such session.");
    if (s.status === "recording" || s.status === "processing") {
      throw new DatasetError(409, "busy", "It is still running or being processed.");
    }
    if (b.fps !== undefined) {
      await prisma.datasetSession.update({ where: { id }, data: { fps: b.fps } });
    }
    await prisma.datasetSession.update({ where: { id }, data: { status: "processing", error: null } });
    void enqueueProcessing(id);
    res.json({ session_id: id, status: "processing" });
  } catch (e) {
    fail(res, e, next);
  }
});

// POST /api/admin/dataset/:id/download-link
datasetAdminRouter.post("/:id/download-link", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = parseInt(req.params.id, 10);
    const s = await prisma.datasetSession.findUnique({ where: { id } });

    if (!s) throw new DatasetError(404, "not_found", "No such session.");
    if (s.status !== "ready") throw new DatasetError(409, "not_ready", "The dataset is not ready yet.");
    // A path, not a full URL: the console prefixes its own API base.
    res.json({ path: `/api/dataset/download/${signDownload(id)}`, expires_in_s: 300 });
  } catch (e) {
    fail(res, e, next);
  }
});

// DELETE /api/admin/dataset/:id
datasetAdminRouter.delete("/:id", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await deleteSession(parseInt(req.params.id, 10));
    res.json({ deleted: true });
  } catch (e) {
    fail(res, e, next);
  }
});

// ── Conveyor configuration ────────────────────────────────────────────────────

async function conveyorView() {
  const values = await readConveyorValues();

  return {
    fields: CONVEYOR_FIELDS.map((f) => ({
      id: f.id,
      group: f.group,
      label: f.label,
      help: f.help,
      unit: f.unit,
      min: f.min,
      max: f.max,
      default: f.def,
      value: values[f.id],
    })),
    bin_wait_ms: binWaitMs(values),
    // What each kiosk's board last reported it is using.
    boards: (await prisma.kiosk.findMany({ select: { id: true, name: true } })).map((k) => ({
      kiosk_id: k.id,
      kiosk_name: k.name,
      applied: appliedOnBoard(k.id, values),
    })),
  };
}

// GET /api/admin/conveyor
conveyorAdminRouter.get("/", async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await conveyorView());
  } catch (e) {
    next(e);
  }
});

const conveyorBody = z.object({
  values: z.record(z.unknown()),
  reset: z.boolean().optional(),
});

// PUT /api/admin/conveyor
conveyorAdminRouter.put("/", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const b = conveyorBody.parse(req.body);
    const current = await readConveyorValues();
    const incoming: Record<string, unknown> = b.reset
      ? Object.fromEntries(CONVEYOR_FIELDS.map((f) => [f.id, f.def]))
      : b.values;
    const errors = validateConveyor(incoming, current);

    if (Object.keys(errors).length > 0) {
      res.status(422).json({ error: "invalid", errors });

      return;
    }
    for (const [id, v] of Object.entries(incoming)) {
      const f = CONVEYOR_FIELDS.find((x) => x.id === id)!;

      await prisma.systemSetting.upsert({
        where: { key: f.setting },
        update: { value: String(v) },
        create: { key: f.setting, value: String(v) },
      });
    }
    invalidateSettingsCache();
    log.admin(`Conveyor config UPDATE — ${Object.keys(incoming).join(", ")}${b.reset ? " (reset)" : ""}`);

    // Straight to every kiosk's board; the board echoes what it applied.
    const kiosks = await prisma.kiosk.findMany({ select: { id: true } });

    for (const k of kiosks) await pushConveyorConfig(k.id);
    res.json(await conveyorView());
  } catch (e) {
    next(e);
  }
});

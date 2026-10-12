import prisma from "../prisma";
import { queueCommand } from "./commandService";
import { getSettings } from "./settingsService";
import {
  CONVEYOR_FIELDS,
  boardPayload,
  conveyorValuesFrom,
  type ConveyorValues,
} from "./conveyorFields";

/**
 * Reading the conveyor settings and pushing them to a kiosk's board. The
 * fields, ranges and validation are in conveyorFields.ts.
 */

export async function readConveyorValues(): Promise<ConveyorValues> {
  return conveyorValuesFrom(await getSettings());
}

/**
 * Queue the current values for a kiosk's board. Older still-pending copies are
 * expired first: a board in a crash loop boots every minute, and each boot
 * asks for the config again, which would otherwise pile commands up.
 */
export async function pushConveyorConfig(kioskId: number): Promise<void> {
  await prisma.deviceCommand.updateMany({
    where: {
      kioskId,
      commandType: "set_conveyor_config",
      status: "PENDING",
    },
    data: { status: "EXPIRED" },
  });
  await queueCommand(
    kioskId,
    "set_conveyor_config",
    boardPayload(await readConveyorValues()),
  );
}

/**
 * What each board last said it APPLIED. The board answers a
 * `set_conveyor_config` with a `conveyor_cfg` event carrying the values it is
 * now using after its own clamping, so the admin page can show "the kiosk
 * confirmed it" rather than "the server sent it". Kept in memory: it is about
 * the board's current state, and a rebooted board re-asks for the config.
 */
export interface AppliedConfig {
  at: number;
  clamped: boolean;
  values: ConveyorValues;
  /** True when every value the board reports equals what is set now. */
  matches: boolean;
}

const applied = new Map<number, Omit<AppliedConfig, "matches">>();

export function recordConveyorApplied(
  kioskId: number,
  body: Record<string, unknown>,
  now = Date.now(),
): void {
  const values: ConveyorValues = {};

  for (const f of CONVEYOR_FIELDS) {
    const v = body[f.id];

    if (typeof v !== "number") return; // a partial echo says nothing reliable
    values[f.id] = v;
  }
  applied.set(kioskId, { at: now, clamped: body.clamped === true, values });
}

export function appliedOnBoard(
  kioskId: number,
  current?: ConveyorValues,
): (Omit<AppliedConfig, "matches"> & { matches: boolean | null }) | null {
  const a = applied.get(kioskId);

  if (!a) return null;

  return {
    ...a,
    matches: current ? CONVEYOR_FIELDS.every((f) => a.values[f.id] === current[f.id]) : null,
  };
}

/** Test seam only. */
export function _resetApplied() {
  applied.clear();
}

import prisma from "../prisma";
import { getSettings, n } from "./settingsService";

export const CREDIT_TIER_COUNT = 6;

export interface CreditTier {
  minMl: number;
  points: number;
  grams: number;
}

export function creditTiers(s: Record<string, string>): CreditTier[] {
  const tiers: CreditTier[] = [];
  for (let i = 1; i <= CREDIT_TIER_COUNT; i++) {
    tiers.push({
      minMl: n(s, `credit_t${i}_min_ml`),
      points: n(s, `credit_t${i}_points`),
      grams: n(s, `credit_t${i}_grams`),
    });
  }
  return tiers.sort((a, b) => a.minMl - b.minMl);
}

/**
 * The table row a bottle falls in: the largest size it reaches. A bottle
 * smaller than the first row still gets the first row - it is a real bottle
 * the AI accepted, and the smallest tier is the cheapest one to pay.
 */
export function tierForVolume(
  volumeMl: number,
  tiers: CreditTier[],
): CreditTier {
  let match = tiers[0];
  for (const t of tiers) if (volumeMl >= t.minMl) match = t;
  return match;
}

/**
 * Credits EARNED by recycling, for totals. A temporary-account claim (refType
 * "guest_claim", 2026-10-03) writes an EARN on the receiving account for
 * credits already counted when the guest earned them; summing every EARN would
 * count those twice. The explicit null branch matters: SQL's `<>` drops NULLs.
 */
export const EARNED_WHERE = {
  type: "EARN" as const,
  OR: [{ refType: null }, { refType: { not: "guest_claim" } }],
};

/** Points are kept to half-point steps so the ledger stays exact. */
export function roundToHalf(points: number): number {
  return Math.round(points * 2) / 2;
}

export async function creditsForVolume(volumeMl: number): Promise<number> {
  const s = await getSettings();
  return roundToHalf(tierForVolume(volumeMl, creditTiers(s)).points);
}

export async function awardCredits(
  userId: number,
  amount: number,
  refType: string,
  refId: number,
) {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { creditBalance: { increment: amount } },
  });
  return prisma.creditTransaction.create({
    data: {
      userId,
      type: "EARN",
      amount,
      balanceAfter: user.creditBalance,
      refType,
      refId,
    },
  });
}

export async function spendCredits(
  userId: number,
  amount: number,
  refType: string,
  refId: number,
) {
  // One conditional update, not read-then-decrement: a guest-account claim
  // (2026-10-03) can empty a balance between the two, which would have left
  // it negative.
  const taken = await prisma.user.updateMany({
    where: { id: userId, creditBalance: { gte: amount } },
    data: { creditBalance: { decrement: amount } },
  });
  if (taken.count !== 1) throw new Error("Insufficient credits");
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return prisma.creditTransaction.create({
    data: {
      userId,
      type: "SPEND",
      amount,
      balanceAfter: updated.creditBalance,
      refType,
      refId,
    },
  });
}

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
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.creditBalance < amount) throw new Error("Insufficient credits");
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { creditBalance: { decrement: amount } },
  });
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

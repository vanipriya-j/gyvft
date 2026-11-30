import "server-only";
import type { Sql } from "postgres";
export async function adjustmentStorageReady(tx: Sql) {
  const [r] =
    await tx`SELECT to_regclass('gyvft_reward_adjustments') IS NOT NULL AS ready`;
  return !!r?.ready;
}

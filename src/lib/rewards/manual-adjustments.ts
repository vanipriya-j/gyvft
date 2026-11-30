import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Sql } from "postgres";
import { z } from "zod";
import { getSql, withTransaction } from "@/lib/database/client";
import { operationsValueKey } from "@/lib/security/operations-values";
import { AppError } from "@/lib/errors/app-error";
import { isDemoAccount } from "@/lib/customer/demo-accounts";
import {
  adjustmentInput,
  manualRewardSourcePrefix,
  type PointAdjustmentInput,
  type PointAdjustmentPreview,
} from "./adjustment-model";
import { adjustmentStorageReady } from "./adjustment-storage";
import {
  fingerprint,
  lockWallet,
  reconcileEarnings,
  rewardJournal,
  walletTotals,
} from "./store";
import { runPendingMigrations } from "@/lib/database/migrations";
const conflict = (s: string) => new AppError("CONFLICT", s);
const inputHash = (i: PointAdjustmentInput) =>
  fingerprint({ customerId: i.customerId, points: i.points, reason: i.reason });
export async function pointAdjustmentStatus() {
  return { installed: await adjustmentStorageReady(getSql()) };
}
export async function activatePointAdjustments() {
  await runPendingMigrations(getSql(), undefined, "reward-adjustments");
  return {
    installed: true,
    message: "Point adjustments are enabled. No balances were changed.",
  };
}
async function requireStorage(tx: Sql) {
  if (!(await adjustmentStorageReady(tx)))
    throw new AppError(
      "SETUP_REQUIRED",
      "Enable point adjustments in this screen first.",
    );
}
async function requireActiveWallet(tx: Sql, id: string) {
  const [w] =
    await tx`SELECT w.customer_id,w.account_id,w.email,a.is_active FROM gyvft_reward_wallets w LEFT JOIN gyvft_customer_accounts a ON a.id=w.account_id WHERE w.customer_id=${id}`;
  if (!w) throw new AppError("NOT_FOUND", "This rewards wallet was not found.");
  if (
    (w.account_id && isDemoAccount(String(w.account_id))) ||
    w.is_active === false
  )
    throw conflict("Choose an active, non-sample customer.");
  return w;
}
async function snapshot(tx: Sql, id: string) {
  const rows =
    await tx`SELECT order_id,earned,spent,held,expired,removed,available_at::text,expires_at::text FROM gyvft_reward_lots WHERE customer_id=${id} ORDER BY order_id`;
  const orders =
    await tx`SELECT id,updated_at::text,snapshot_hash,authorised,reviewed_paise,reviewed_version::text FROM gyvft_reward_orders WHERE customer_id=${id} ORDER BY id`;
  const coupons =
    await tx`SELECT id,state,points FROM gyvft_reward_coupons WHERE customer_id=${id} AND state IN ('creating','active','uncertain') ORDER BY id`;
  return fingerprint({
    rows: [...rows],
    orders: [...orders],
    coupons: [...coupons],
  });
}
function signedToken(data: unknown) {
  const value = Buffer.from(JSON.stringify(data)).toString("base64url");
  return (
    value +
    "." +
    createHmac(
      "sha256",
      operationsValueKey("gyvft:point-adjustment-preview:v1"),
    )
      .update(value)
      .digest("base64url")
  );
}
function verifyToken(token: string, input: PointAdjustmentInput) {
  try {
    const [value, mac, ...rest] = token.split(".");
    if (rest.length || !mac) throw Error();
    const expected = createHmac(
      "sha256",
      operationsValueKey("gyvft:point-adjustment-preview:v1"),
    )
      .update(value)
      .digest();
    const actual = Buffer.from(mac, "base64url");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw Error();
    const data = z
      .object({
        requestId: z.string().uuid(),
        payload: z.string(),
        snapshot: z.string(),
        expires: z.number(),
      })
      .strict()
      .parse(JSON.parse(Buffer.from(value, "base64url").toString()));
    if (
      data.requestId !== input.requestId ||
      data.payload !== inputHash(input) ||
      data.expires < Date.now()
    )
      throw Error();
    return data;
  } catch {
    throw conflict(
      "This preview changed or expired. Preview the adjustment again.",
    );
  }
}
class PreviewRollback extends Error {
  constructor(public result: PointAdjustmentPreview) {
    super("Preview rollback");
  }
}
export async function previewPointAdjustment(
  raw: unknown,
): Promise<PointAdjustmentPreview> {
  const input = adjustmentInput.parse(raw);
  try {
    await withTransaction(async (tx) => {
      await requireStorage(tx);
      await lockWallet(tx, input.customerId);
      await requireActiveWallet(tx, input.customerId);
      await reconcileEarnings(tx, input.customerId);
      const balance = await walletTotals(tx, input.customerId);
      if (input.points < 0 && -input.points > balance.available)
        throw conflict(
          "You can only remove available points. Reserved, used and pending points are protected.",
        );
      if (input.points > 0 && balance.debt)
        throw conflict(
          "This wallet has an order adjustment debt. Resolve it before adding manual points.",
        );
      const expires = Date.now() + 10 * 60000;
      const result = {
        token: signedToken({
          requestId: input.requestId,
          payload: inputHash(input),
          snapshot: await snapshot(tx, input.customerId),
          expires,
        }),
        before: balance.available,
        after: balance.available + input.points,
        change: input.points,
        reserved: balance.reserved,
        expiresAt: new Date(expires).toISOString(),
      };
      throw new PreviewRollback(result);
    });
  } catch (e) {
    if (e instanceof PreviewRollback) return e.result;
    throw e;
  }
  throw Error("Preview did not complete");
}
export async function applyPointAdjustment(raw: unknown, token: string) {
  const input = adjustmentInput.parse(raw),
    hash = inputHash(input);
  return withTransaction(async (tx) => {
    await requireStorage(tx);
    await lockWallet(tx, input.customerId);
    await requireActiveWallet(tx, input.customerId);
    const [prior] =
      await tx`SELECT * FROM gyvft_reward_adjustments WHERE id=${input.requestId}::uuid`;
    if (prior) {
      if (prior.customer_id !== input.customerId || prior.payload_hash !== hash)
        throw conflict(
          "This adjustment reference has already been used for a different change.",
        );
      return {
        message: "This adjustment was already applied. It was not repeated.",
        before: Number(prior.before_available),
        after: Number(prior.after_available),
        change: Number(prior.points),
        replayed: true,
      };
    }
    const preview = verifyToken(token, input);
    await reconcileEarnings(tx, input.customerId);
    if ((await snapshot(tx, input.customerId)) !== preview.snapshot)
      throw conflict(
        "This customer’s points changed. Preview the adjustment again.",
      );
    const before = await walletTotals(tx, input.customerId);
    if (input.points < 0 && -input.points > before.available)
      throw conflict("There are not enough available points to remove.");
    if (input.points > 0 && before.debt)
      throw conflict("Resolve the wallet’s adjustment debt first.");
    const allocations: { source: string; points: number }[] = [];
    if (input.points > 0) {
      // Administrative earning source, not a Shopify order or sale. It never enters provider APIs.
      const source = manualRewardSourcePrefix + input.requestId;
      await tx`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,authorised,authorised_at,snapshot_hash,is_historical) SELECT ${source},customer_id,email,now(),now(),now(),'excluded','Administrative point credit',0,true,now(),${hash},false FROM gyvft_reward_wallets WHERE customer_id=${input.customerId}`;
      await tx`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,available_at,expires_at) VALUES(${source},${input.customerId},${input.points},now(),now()+interval '365 days')`;
      allocations.push({ source, points: input.points });
    } else {
      let left = -input.points;
      const lots =
        await tx`SELECT * FROM gyvft_reward_lots WHERE customer_id=${input.customerId} AND expires_at>now() AND earned-spent-held-expired-removed>0 ORDER BY expires_at,order_id FOR UPDATE`;
      for (const lot of lots) {
        const amount = Math.min(
          left,
          Number(lot.earned) -
            Number(lot.spent) -
            Number(lot.held) -
            Number(lot.expired) -
            Number(lot.removed),
        );
        if (amount <= 0) continue;
        await tx`UPDATE gyvft_reward_lots SET removed=removed+${amount} WHERE order_id=${lot.order_id}`;
        allocations.push({ source: String(lot.order_id), points: amount });
        left -= amount;
        if (!left) break;
      }
      if (left) throw conflict("Available points changed. Preview again.");
    }
    const after = await walletTotals(tx, input.customerId);
    await tx`INSERT INTO gyvft_reward_adjustments(id,customer_id,points,reason,payload_hash,before_available,after_available,allocations) VALUES(${input.requestId}::uuid,${input.customerId},${input.points},${input.reason},${hash},${before.available},${after.available},${tx.json(allocations)})`;
    await rewardJournal(
      tx,
      input.customerId,
      input.points > 0 ? "manual-add" : "manual-remove",
      input.points,
      input.requestId,
      input.reason,
    );
    return {
      message:
        input.points > 0
          ? "Points added. The reason is saved in rewards activity."
          : "Points removed. The reason is saved in rewards activity.",
      before: before.available,
      after: after.available,
      change: input.points,
      replayed: false,
    };
  });
}

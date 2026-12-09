import "server-only";
import { mergedAccountFilter } from "@/lib/customer/account-merge-records";
import type { Sql } from "postgres";
import { withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { wholePoints } from "./policy";
import { rewardHoldSql } from "./hold-clock";
import { rewardExplanation, rewardSources } from "./explanation";
import type { RewardSourcePage } from "./operations-model";
import type {
  RewardTarget,
  RewardPerson,
  RewardBalances,
  RewardCustomerPage,
  RewardCustomerDetail,
  RewardActivityPage,
  RewardCouponPage,
} from "./operations-model";

// A name/email association helps the operator find a wallet. It never binds or verifies it.
const PEOPLE = `SELECT 'wallet:'||w.customer_id AS key,w.customer_id,a.id AS account_id,
  COALESCE(p.name,'') AS name,w.email,a.email AS account_email,a.is_active,
  (w.account_id IS NOT NULL AND w.verified_at IS NOT NULL AND w.verified_email=w.email AND a.email=w.email) AS verified
  FROM gyvft_reward_wallets w
  LEFT JOIN gyvft_customer_accounts a ON a.id=w.account_id OR (w.account_id IS NULL AND a.email=w.email)
  LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
  UNION ALL
  SELECT 'account:'||a.id::text,NULL,a.id,COALESCE(p.name,''),a.email,a.email,a.is_active,false
  FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
  WHERE NOT EXISTS(SELECT 1 FROM gyvft_reward_wallets w WHERE w.account_id=a.id OR (w.account_id IS NULL AND w.email=a.email))`;
const LOT_NET =
  "earned-spent-held-expired-LEAST(COALESCE((to_jsonb(l)->>'removed')::int,0),GREATEST(0,earned-spent-held-expired))";
async function people(tx: Sql) {
  const [ready] =
    await tx`SELECT to_regclass('gyvft_customer_rollout') IS NOT NULL AS ready`;
  const query = ready.ready
    ? PEOPLE.replace(
        "COALESCE(p.name,'') AS name",
        "COALESCE(NULLIF(p.name,''),(SELECT c.name FROM gyvft_customer_rollout c WHERE c.customer_id=w.customer_id),'') AS name",
      )
    : PEOPLE;
  return query + " " + (await mergedAccountFilter(tx));
}
/** Matches the wallet report's per-wallet clamp and verified/account email association. */
export const rewardAccountAvailableJoin = `LEFT JOIN LATERAL (
  SELECT COALESCE(sum(GREATEST(balance.net,0)),0) AS sort_points FROM gyvft_reward_wallets w
  LEFT JOIN LATERAL (SELECT COALESCE(sum(${LOT_NET}),0) AS net FROM gyvft_reward_lots l WHERE l.customer_id=w.customer_id) balance ON true
  WHERE w.account_id=a.id OR (w.account_id IS NULL AND w.email=a.email)
) rewards ON true`;
const BALANCES = `LEFT JOIN LATERAL (
  SELECT COALESCE(sum(earned),0) AS earned,COALESCE(sum(spent),0) AS spent,
  COALESCE(sum(held),0) AS reserved,COALESCE(sum(expired),0) AS expired,
  COALESCE(sum(${LOT_NET}),0) AS net,max(last_calculated_at) AS last_calculated_at,
  COALESCE(bool_or((available_at<=now() AND last_calculated_at<available_at) OR (expires_at<=now() AND last_calculated_at<expires_at)),false) AS update_due
  FROM gyvft_reward_lots l WHERE customer_id=s.customer_id
  ) b ON true
  LEFT JOIN LATERAL (
  SELECT COALESCE(sum(CASE WHEN hold_time IS NULL OR hold_time>now()-interval '14 days' THEN basis ELSE 0 END),0) AS pending_paise,
  COALESCE(sum(CASE WHEN hold_time<=now()-interval '14 days' THEN basis ELSE 0 END),0) AS mature_paise
  FROM (SELECT ${rewardHoldSql("o")} AS hold_time,CASE WHEN classification='excluded' THEN 0 WHEN reviewed_version=updated_at THEN reviewed_paise WHEN classification='d2c' THEN eligible_paise ELSE 0 END AS basis
    FROM gyvft_reward_orders o WHERE customer_id=s.customer_id AND authorised) earning
  ) o ON true`;
const date = (v: unknown) =>
  v ? (v instanceof Date ? v : new Date(String(v))).toISOString() : null;
const number = (v: unknown) => {
  const n = Number(v ?? 0);
  if (!Number.isSafeInteger(n))
    throw new AppError(
      "INTERNAL_ERROR",
      "Rewards report exceeds supported range",
    );
  return n;
};
function person(row: Record<string, unknown>): RewardPerson {
  const net = number(row.net),
    walletId = row.customer_id ? String(row.customer_id) : null;
  const balances: RewardBalances = {
    earned: number(row.earned),
    available: Math.max(0, net),
    debt: Math.max(0, -net),
    reserved: number(row.reserved),
    spent: number(row.spent),
    expired: number(row.expired),
    pending: wholePoints(
      number(row.pending_paise),
      wholePoints(number(row.mature_paise)).carryPaise,
    ).points,
    updateDue: !!row.update_due,
    lastCalculatedAt: date(row.last_calculated_at),
  };
  return {
    key: String(row.key),
    target: walletId
      ? { kind: "wallet", id: walletId }
      : { kind: "account", id: String(row.account_id) },
    name: String(row.name || ""),
    email: String(row.email),
    accountEmail: row.account_email ? String(row.account_email) : null,
    accountId: row.account_id ? String(row.account_id) : null,
    isActive: row.is_active === null ? null : !!row.is_active,
    walletId,
    verified: !!row.verified,
    balances,
  };
}
async function read<T>(fn: (tx: Sql) => Promise<T>) {
  return withTransaction(async (tx) => {
    // Even an accidental call to a write helper must fail rather than alter points during reporting.
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const [ready] =
      await tx`SELECT to_regclass('gyvft_reward_settings') IS NOT NULL AS ready`;
    if (!ready.ready)
      throw new AppError(
        "SETUP_REQUIRED",
        "Rewards setup is pending. Open /setup/rewards.",
      );
    return fn(tx);
  });
}
export async function listRewardCustomers(
  query: string,
  page: number,
): Promise<RewardCustomerPage> {
  const escaped = query.trim().replace(/[\\%_]/g, "\\$&");
  const pattern = "%" + escaped + "%";
  return read(async (tx) => {
    const rows =
      await tx`WITH people AS (${tx.unsafe(await people(tx))}),selected AS (
      SELECT * FROM people WHERE email ILIKE ${pattern} OR account_email ILIKE ${pattern} OR name ILIKE ${pattern}
      ORDER BY email,key LIMIT 26 OFFSET ${page * 25})
      SELECT s.*,b.*,o.* FROM selected s ${tx.unsafe(BALANCES)} ORDER BY s.email,s.key`;
    return {
      customers: rows.slice(0, 25).map(person),
      hasMore: rows.length > 25,
    };
  });
}
/** Used inside the customer's existing read-only transaction; never acquire another pool slot. */
export async function rewardPeopleForAccounts(tx: Sql, ids: string[]) {
  if (!ids.length) return [];
  const rows =
    await tx`WITH people AS (${tx.unsafe(await people(tx))}),selected AS (SELECT * FROM people WHERE account_id=ANY(${ids}::uuid[]))
    SELECT s.*,b.*,o.* FROM selected s ${tx.unsafe(BALANCES)}`;
  return rows.map(person);
}
async function requireWallet(tx: Sql, id: string) {
  const [wallet] =
    await tx`SELECT customer_id FROM gyvft_reward_wallets WHERE customer_id=${id}`;
  if (!wallet)
    throw new AppError(
      "NOT_FOUND",
      "This rewards wallet was not found. Refresh the customer list.",
    );
}
async function activity(
  tx: Sql,
  id: string,
  before: string | null,
): Promise<RewardActivityPage> {
  const rows =
    await tx`SELECT l.id::text,l.kind,l.points,l.reference,l.detail,l.created_at,c.code AS coupon_code,c.order_id
    FROM gyvft_reward_ledger l LEFT JOIN gyvft_reward_coupons c ON c.id::text=l.reference AND c.customer_id=l.customer_id
    WHERE l.customer_id=${id} AND (${before}::bigint IS NULL OR l.id<${before}::bigint) ORDER BY l.id DESC LIMIT 51`;
  const entries = rows.slice(0, 50).map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    points: number(r.points),
    reference: String(r.reference),
    detail: String(r.detail),
    createdAt: date(r.created_at)!,
    couponCode: r.coupon_code ? String(r.coupon_code) : null,
    orderId: r.order_id ? String(r.order_id) : null,
  }));
  return { entries, next: rows.length > 50 ? entries.at(-1)!.id : null };
}
type CouponCursor = { at: string; id: string } | null;
async function coupons(
  tx: Sql,
  id: string,
  before: CouponCursor,
): Promise<RewardCouponPage> {
  const rows =
    await tx`SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
    FROM gyvft_reward_coupons WHERE customer_id=${id}
    AND (${before?.at ?? null}::timestamptz IS NULL OR (created_at,id)<(${before?.at ?? null}::timestamptz,${before?.id ?? null}::uuid))
    ORDER BY created_at DESC,id DESC LIMIT 26`;
  const entries = rows.slice(0, 25).map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    code: String(r.code),
    points: number(r.points),
    minimumPaise: number(r.minimum_paise),
    state: String(r.state),
    createdAt: date(r.created_at)!,
    expiresAt: date(r.expires_at)!,
    checkedAt: date(r.checked_at),
    orderId: r.order_id ? String(r.order_id) : null,
  }));
  return {
    entries,
    next:
      rows.length > 25
        ? { at: String(rows[24].cursor_at), id: String(rows[24].id) }
        : null,
  };
}
export async function rewardCustomerDetail(
  target: RewardTarget,
): Promise<RewardCustomerDetail> {
  return read(async (tx) => {
    const key = target.kind + ":" + target.id;
    const [row] =
      await tx`WITH people AS (${tx.unsafe(await people(tx))}),selected AS (SELECT * FROM people WHERE key=${key})
      SELECT s.*,b.*,o.* FROM selected s ${tx.unsafe(BALANCES)}`;
    if (!row)
      throw new AppError(
        "NOT_FOUND",
        "This customer changed or was not found. Refresh the customer list.",
      );
    const customer = person(row),
      id = customer.walletId;
    if (!id)
      return {
        customer,
        activity: { entries: [], next: null },
        coupons: { entries: [], next: null },
        awaitingApproval: 0,
        explanation: await rewardExplanation(tx, customer),
      };
    const [history, codes, awaiting] = await Promise.all([
      activity(tx, id, null),
      coupons(tx, id, null),
      tx`SELECT count(*)::int AS n FROM gyvft_reward_orders WHERE customer_id=${id} AND NOT authorised AND classification!='excluded'`,
    ]);
    return {
      customer,
      activity: history,
      coupons: codes,
      awaitingApproval: number(awaiting[0].n),
      explanation: await rewardExplanation(tx, customer),
    };
  });
}
export async function rewardCustomerActivity(
  id: string,
  before: string | null,
) {
  return read(async (tx) => {
    await requireWallet(tx, id);
    return activity(tx, id, before);
  });
}
export async function rewardCustomerCoupons(id: string, before: CouponCursor) {
  return read(async (tx) => {
    await requireWallet(tx, id);
    return coupons(tx, id, before);
  });
}
export async function rewardCustomerSources(
  id: string,
  before: RewardSourcePage["next"],
) {
  return read(async (tx) => {
    await requireWallet(tx, id);
    return rewardSources(tx, id, before);
  });
}

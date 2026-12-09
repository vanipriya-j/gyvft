import "server-only";
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { getSql, withTransaction } from "@/lib/database/client";
import { hashCustomerPassword, newOpaqueToken } from "@/lib/customer/password";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
import {
  REWARD_CUSTOMER,
  REWARD_ORDER_FIELDS,
  ensureRewardConnection,
  RewardConnectionError,
  rewardOrderFact,
  rewardsShopify,
  type RawRewardOrder,
} from "@/services/shopify/rewards";
import { ALL_REWARD_PRODUCTS, classifyOrder, wholePoints } from "./policy";
import { rolloutOrderDecision } from "./client-order-policy";
import type { RolloutPolicy } from "./client-rollout-model";
import type { RolloutOrder } from "./client-rollout-source";
import {
  fingerprint,
  lockWallet,
  openingSnapshot,
  reconcileEarnings,
  rewardConflict,
  rewardSettings,
  walletTotals,
  type Settings,
} from "./store";
import {
  pilotCustomerSchema,
  type PilotCustomer,
  type PilotPreview,
} from "./pilot-model";

export const PILOT_ORDERS =
  `query GYVFTPilotRewardOrders($query:String!,$after:String) {
  orders(first:10,after:$after,query:$query,sortKey:UPDATED_AT) {
    pageInfo { hasNextPage endCursor } nodes { ...GYVFTRewardOrder }
  }
}` + REWARD_ORDER_FIELDS;

export async function pilotStatus() {
  const [tables] = await getSql()`SELECT
    to_regclass('gyvft_customer_accounts') IS NOT NULL AND
    to_regclass('gyvft_customer_profiles') IS NOT NULL AND
    to_regclass('gyvft_operations_intakes') IS NOT NULL AND
    to_regclass('gyvft_reward_settings') IS NOT NULL AS ready`;
  if (!tables.ready)
    throw rewardConflict(
      "Required customer intake or rewards tables are missing. Check /setup/operations-intake and /setup/rewards. This page does not run migrations.",
    );
  const settings = await rewardSettings();
  return { enabled: settings.enabled, scope: ALL_REWARD_PRODUCTS };
}

async function fetchCustomerOrders(customer: PilotCustomer) {
  try {
    await ensureRewardConnection();
  } catch (e) {
    if (e instanceof RewardConnectionError) throw rewardConflict(e.message);
    throw rewardConflict(
      "Shopify connection could not be checked. Nothing was saved.",
    );
  }
  const identity = await rewardsShopify<{
    customer: {
      id: string;
      defaultEmailAddress: { emailAddress: string } | null;
    } | null;
  }>(REWARD_CUSTOMER, { id: customer.shopifyCustomerId });
  if (
    identity.customer?.id !== customer.shopifyCustomerId ||
    identity.customer.defaultEmailAddress?.emailAddress.toLowerCase() !==
      customer.email
  )
    throw rewardConflict(
      "Shopify customer email changed or is missing. Check the selected customer before importing.",
    );
  const orders: RawRewardOrder[] = [];
  let after: string | null = null;
  const start = Date.now();
  for (let page = 0; page < 10; page++) {
    const result: {
      orders: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: RawRewardOrder[];
      };
    } = await rewardsShopify(PILOT_ORDERS, {
      query: `customer_id:${customer.shopifyCustomerId.split("/").at(-1)}`,
      after,
    });
    for (const raw of result.orders.nodes) {
      if (
        raw.customer?.id !== customer.shopifyCustomerId ||
        raw.customer.defaultEmailAddress?.emailAddress.toLowerCase() !==
          customer.email ||
        orders.some((o) => o.id === raw.id)
      )
        throw rewardConflict(
          "Shopify returned a changed or repeated customer order. Nothing was saved.",
        );
      orders.push(raw);
    }
    if (!result.orders.pageInfo.hasNextPage) return orders;
    if (
      !result.orders.pageInfo.endCursor ||
      result.orders.pageInfo.endCursor === after ||
      Date.now() - start > 25000
    )
      break;
    after = result.orders.pageInfo.endCursor;
  }
  throw rewardConflict(
    "Customer history exceeds this test's bounded scan. Nothing was saved; use the full rewards workflow for this customer.",
  );
}

/** Holds settings, wallet and account locks; no provider/network work happens in this transaction. */
export async function stageAndPreview(
  tx: Sql,
  customer: PilotCustomer,
  raw: RawRewardOrder[],
  settings: Settings,
  zeroAccountId?: string,
  bulk?: RolloutPolicy,
) {
  const [current] =
    await tx`SELECT * FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
  if (
    current.revision !== settings.revision ||
    (!bulk && current.sync_until) ||
    (current.lease_until &&
      new Date(current.lease_until).getTime() > Date.now())
  )
    throw rewardConflict(
      "Rewards settings or scan changed. Finish the scan and check this customer again.",
    );
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${"customer-pilot:" + (customer.email || customer.shopifyCustomerId)},0))`;
  const [account] = customer.email
    ? await tx`SELECT id,email,is_active,updated_at,to_jsonb(a)->>'shopify_customer_id' AS native_id FROM gyvft_customer_accounts a WHERE email=${customer.email} FOR UPDATE`
    : [];
  if (
    account &&
    (!account.is_active || demoAccountIds.includes(String(account.id)))
  )
    throw rewardConflict(
      "This email belongs to an inactive or demo account. Nothing was saved.",
    );
  if (zeroAccountId && account?.id !== zeroAccountId)
    throw rewardConflict(
      "This repair requires the same existing active customer account. No account was created.",
    );
  if (account?.native_id && account.native_id !== customer.shopifyCustomerId)
    throw rewardConflict(
      "This email is already linked to another Aarla customer. Reconcile that identity before importing rewards.",
    );
  const conflicts = customer.email
    ? await tx`SELECT customer_id FROM gyvft_reward_wallets WHERE customer_id<>${customer.shopifyCustomerId} AND (email=${customer.email} OR account_id=${account?.id ?? null}::uuid) LIMIT 1`
    : [];
  if (conflicts.length)
    throw rewardConflict(
      "Another rewards wallet already uses this account or email. Reconcile the duplicate before importing rewards.",
    );
  const [wallet] =
    await tx`SELECT email,account_id,verified_at FROM gyvft_reward_wallets WHERE customer_id=${customer.shopifyCustomerId} FOR UPDATE`;
  if (
    bulk &&
    wallet &&
    !wallet.email &&
    !wallet.account_id &&
    !wallet.verified_at &&
    customer.email
  ) {
    await tx`UPDATE gyvft_reward_wallets SET email=${customer.email} WHERE customer_id=${customer.shopifyCustomerId}`;
    wallet.email = customer.email;
  }
  if (
    wallet &&
    (wallet.email !== customer.email ||
      (wallet.account_id && wallet.account_id !== account?.id))
  )
    throw rewardConflict(
      "The existing wallet identity needs review. No wallet was reassigned.",
    );
  await tx`INSERT INTO gyvft_reward_wallets(customer_id,email) VALUES(${customer.shopifyCustomerId},${customer.email}) ON CONFLICT(customer_id) DO NOTHING`;
  await lockWallet(tx, customer.shopifyCustomerId);
  const zeroLots = zeroAccountId
    ? await tx`SELECT order_id,earned,spent,held,expired,to_jsonb(l)->>'removed' AS removed,available_at,expires_at FROM gyvft_reward_lots l WHERE customer_id=${customer.shopifyCustomerId} ORDER BY order_id`
    : null;
  if (
    zeroAccountId &&
    (await walletTotals(tx, customer.shopifyCustomerId)).available !== 0
  )
    throw rewardConflict(
      "This customer no longer has a zero available balance. Refresh the repair list.",
    );
  const reviews: { id: string; reason: string }[] = [];
  let excluded = 0;
  for (const order of raw) {
    const bulkDecision = bulk
      ? rolloutOrderDecision(order as RolloutOrder, bulk)
      : null;
    const fact = bulkDecision?.fact || rewardOrderFact(order),
      classified = bulkDecision?.classified || classifyOrder(fact);
    const hash = fingerprint(fact);
    const [prior] =
      await tx`SELECT o.*,l.customer_id AS lot_customer,l.earned AS old_earned FROM gyvft_reward_orders o LEFT JOIN gyvft_reward_lots l ON l.order_id=o.id WHERE o.id=${fact.id} FOR UPDATE OF o`;
    if (
      bulk &&
      prior &&
      new Date(prior.updated_at).getTime() > new Date(fact.updatedAt).getTime()
    )
      throw rewardConflict(
        "The native order snapshot is older than the saved order. Retry this client.",
      );
    if (
      prior &&
      (prior.customer_id !== customer.shopifyCustomerId ||
        (prior.lot_customer &&
          prior.lot_customer !== customer.shopifyCustomerId) ||
        (!bulk && prior.authorised && prior.snapshot_hash !== hash))
    )
      throw rewardConflict(
        "An existing credited order changed. Reconcile it in Operations Rewards before this test; existing credits were preserved.",
      );
    if (
      bulk &&
      prior?.reviewed_version &&
      new Date(prior.reviewed_version).getTime() !==
        new Date(fact.updatedAt).getTime()
    ) {
      if (!Number(prior.old_earned))
        await tx`UPDATE gyvft_reward_orders SET updated_at=${fact.updatedAt},classification='review',reason='An owner-reviewed order changed; review its current evidence before releasing points',hold_basis='delivery',delivered_at=NULL,delivery_source=NULL,delivery_checked_at=now() WHERE id=${fact.id}`;
      reviews.push({
        id: fact.id,
        reason:
          "An owner-reviewed order changed; existing credits and decisions were preserved.",
      });
      continue;
    }
    if (
      classified.classification === "review" &&
      (!prior?.reviewed_version ||
        new Date(prior.reviewed_version).getTime() !==
          new Date(fact.updatedAt).getTime())
    )
      reviews.push({ id: fact.id, reason: classified.reason });
    if (classified.classification === "excluded") excluded++;
    await tx`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,codes,snapshot_hash,is_historical,authorised)
      VALUES(${fact.id},${fact.customer},${fact.email},${fact.createdAt},${fact.paidAt},${fact.updatedAt},${classified.classification},${classified.reason},${classified.eligiblePaise},${fact.codes},${hash},true,false)
      ON CONFLICT(id) DO UPDATE SET paid_at=excluded.paid_at,updated_at=excluded.updated_at,classification=excluded.classification,reason=excluded.reason,eligible_paise=excluded.eligible_paise,codes=excluded.codes,snapshot_hash=excluded.snapshot_hash,synced_at=now()
      WHERE ${!!bulk} OR NOT gyvft_reward_orders.authorised`;
    if (
      bulkDecision &&
      (!prior?.authorised ||
        !Number(prior.old_earned) ||
        prior.hold_basis === "delivery")
    )
      await tx`UPDATE gyvft_reward_orders SET hold_basis='delivery',delivered_at=${bulkDecision.delivery.at},delivery_source=${bulkDecision.delivery.source},delivery_checked_at=now() WHERE id=${fact.id}`;
  }
  const snapshot = await openingSnapshot(
    tx,
    [customer.shopifyCustomerId],
    raw.map((o) => o.id),
    true,
  );
  const matureBasis = snapshot.rows
    .filter((r) => r.matured)
    .reduce((sum, r) => sum + Number(r.basis), 0);
  const totalBasis = snapshot.rows.reduce((sum, r) => sum + Number(r.basis), 0);
  // Version/identity and live order facts are bound to the review, including excluded orders.
  let hash = fingerprint({
    version: "customer-pilot-all-products-v2",
    ...(bulk ? { bulk, bulkFacts: raw } : {}),
    ...(zeroAccountId ? { zeroAccountId, zeroLots } : {}),
    customer,
    settings: {
      scope: ALL_REWARD_PRODUCTS,
      revision: current.revision,
      enabled: current.enabled,
    },
    account: account || null,
    wallet: wallet || null,
    facts: raw.map(rewardOrderFact).sort((a, b) => a.id.localeCompare(b.id)),
    snapshot: snapshot.hash,
  });
  let repair: PilotPreview["repair"];
  if (zeroAccountId) {
    await authoriseAndReconcile(
      tx,
      customer.shopifyCustomerId,
      snapshot.candidates.map((o) => String(o.id)),
    );
    const balance = await walletTotals(tx, customer.shopifyCustomerId);
    const pending =
      wholePoints(totalBasis).points - wholePoints(matureBasis).points;
    const reasons: string[] = [];
    if (reviews.length)
      reasons.push(
        `${reviews.length} orders still need retail, refund or evidence review.`,
      );
    if (pending)
      reasons.push(
        `${pending} points are pending under the 14-day payment hold.`,
      );
    if (excluded)
      reasons.push(
        `${excluded} orders are excluded under the existing rewards policy.`,
      );
    if (balance.spent)
      reasons.push(`${balance.spent} points have already been used.`);
    if (balance.reserved)
      reasons.push(`${balance.reserved} points are reserved for checkout.`);
    const expired = (zeroLots || []).reduce((n, l) => n + Number(l.expired), 0);
    const removed = (zeroLots || []).reduce(
      (n, l) => n + Number(l.removed || 0),
      0,
    );
    if (expired) reasons.push(`${expired} points have expired.`);
    if (removed)
      reasons.push("Existing manual point deductions are preserved.");
    if (balance.debt)
      reasons.push(`${balance.debt} points of existing debt remain.`);
    if (!raw.length)
      reasons.push("No Aarla orders were found for this customer.");
    else if (
      !balance.available &&
      !pending &&
      !reviews.length &&
      !balance.spent &&
      !balance.reserved &&
      !expired &&
      !removed &&
      !balance.debt
    )
      reasons.push(
        "No whole points are due from eligible merchandise; fractions carry forward at ₹50 per point.",
      );
    repair = {
      accountId: zeroAccountId,
      available: balance.available,
      pending,
      actionable: snapshot.candidates.length > 0 || balance.available > 0,
      reasons,
    };
    hash = fingerprint({ before: hash, repair });
  }
  return {
    snapshot,
    account,
    hash,
    preview: {
      customer,
      account: account ? "preserve" : "create",
      orders: raw.length,
      points: repair ? repair.available : snapshot.points,
      ...(repair ? { repair } : {}),
      pendingPoints:
        wholePoints(totalBasis).points - wholePoints(matureBasis).points,
      review: reviews,
      excluded,
      enabled: current.enabled,
    } as Omit<PilotPreview, "id" | "fingerprint">,
  };
}

export async function authoriseAndReconcile(
  tx: Sql,
  customerId: string,
  orderIds: string[],
) {
  await tx`UPDATE gyvft_reward_orders SET authorised=true,authorised_at=now() WHERE id=ANY(${orderIds}::text[]) AND customer_id=${customerId} AND NOT authorised`;
  await reconcileEarnings(tx, customerId);
}

class RolledBackPreview extends Error {
  constructor(readonly result: PilotPreview) {
    super("Preview rolled back");
  }
}
export async function previewPilotCustomer(
  input: unknown,
  zeroAccountId?: string,
): Promise<PilotPreview> {
  const customer = pilotCustomerSchema.parse(input);
  await pilotStatus();
  const settings = await rewardSettings();
  const orders = await fetchCustomerOrders(customer);
  try {
    await withTransaction(async (tx) => {
      const check = await stageAndPreview(
        tx,
        customer,
        orders,
        settings,
        zeroAccountId,
      );
      throw new RolledBackPreview({
        ...check.preview,
        id: randomUUID(),
        fingerprint: check.hash,
      });
    });
  } catch (e) {
    if (e instanceof RolledBackPreview) return e.result;
    throw e;
  }
  throw Error("Preview transaction unexpectedly committed");
}

export async function applyPilotCustomer(
  input: unknown,
  id: string,
  expected: string,
  zeroAccountId?: string,
) {
  const customer = pilotCustomerSchema.parse(input);
  await pilotStatus();
  // A confirmed replay does not require Shopify availability and never awards twice.
  const prior = await appliedResult(getSql(), customer, id, expected);
  if (prior) {
    if (zeroAccountId && prior.accountId !== zeroAccountId)
      throw rewardConflict("This repair receipt belongs to another account.");
    return prior;
  }
  const settings = await rewardSettings();
  const orders = await fetchCustomerOrders(customer);
  const passwordHash = await hashCustomerPassword(newOpaqueToken());
  return withTransaction(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${"pilot-apply:" + id},0))`;
    const replay = await appliedResult(tx, customer, id, expected);
    if (replay) {
      if (zeroAccountId && replay.accountId !== zeroAccountId)
        throw rewardConflict("This repair receipt belongs to another account.");
      return replay;
    }
    const check = await stageAndPreview(
      tx,
      customer,
      orders,
      settings,
      zeroAccountId,
    );
    if (check.hash !== expected)
      throw rewardConflict(
        "Customer or orders changed after the check. Nothing was saved; check this customer again.",
      );
    let accountId = check.account?.id;
    if (!accountId) {
      const [created] =
        await tx`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES(${customer.email},${passwordHash}) ON CONFLICT(email) DO NOTHING RETURNING id`;
      if (!created)
        throw rewardConflict(
          "An account was just created for this email. Check it again to preserve that account.",
        );
      accountId = created.id;
      await tx`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${accountId}::uuid,${customer.name})`;
    }
    await tx`INSERT INTO gyvft_operations_intakes(id,account_id,created_account,input_hash) VALUES(${id}::uuid,${accountId}::uuid,${!check.account},${expected})`;
    const orderIds = check.snapshot.candidates.map((o) => String(o.id));
    if (!zeroAccountId)
      await authoriseAndReconcile(tx, customer.shopifyCustomerId, orderIds);
    await tx`INSERT INTO gyvft_reward_imports(id,state,fingerprint,order_ids,order_count,points,applied_at) VALUES(${id}::uuid,'applied',${expected},${orderIds},${orderIds.length},${check.preview.points},now())`;
    await tx`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${customer.shopifyCustomerId},'pilot-import',0,${id},${zeroAccountId ? "Owner-approved zero-balance reconciliation of verified order earnings; holds, exclusions and manual deductions preserved." : "Owner-approved customer and Shopify opening rewards test; no invitation or welcome bonus."})`;
    // Do not bind/verify wallets by an operator-supplied email. The customer verifies ownership.
    return {
      alreadyApplied: false,
      accountId: String(accountId),
      createdAccount: !check.account,
      points: check.preview.points,
      pendingPoints: check.preview.pendingPoints,
    };
  });
}
async function appliedResult(
  tx: Sql,
  customer: PilotCustomer,
  id: string,
  expected: string,
) {
  const [prior] =
    await tx`SELECT r.fingerprint,r.points,i.account_id,i.created_account,a.email,
    EXISTS(SELECT 1 FROM gyvft_reward_ledger l WHERE l.reference=r.id::text AND l.kind='pilot-import' AND l.customer_id=${customer.shopifyCustomerId}) AS matched
    FROM gyvft_reward_imports r JOIN gyvft_operations_intakes i ON i.id=r.id JOIN gyvft_customer_accounts a ON a.id=i.account_id
    WHERE r.id=${id}::uuid AND r.state='applied'`;
  if (!prior) return null;
  if (
    prior.fingerprint !== expected ||
    prior.email !== customer.email ||
    !prior.matched
  )
    throw rewardConflict(
      "This apply key belongs to a different reviewed customer.",
    );
  return {
    alreadyApplied: true,
    accountId: String(prior.account_id),
    createdAccount: !!prior.created_account,
    points: Number(prior.points),
  };
}

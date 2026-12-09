import "server-only";
import { getSql, withTransaction } from "@/lib/database/client";
import { runPendingMigrations } from "@/lib/database/migrations";
import { hashCustomerPassword, newOpaqueToken } from "@/lib/customer/password";
import {
  rewardSettings,
  walletTotals,
  fingerprint,
  rewardConflict,
} from "./store";
import { pilotStatus, stageAndPreview, authoriseAndReconcile } from "./pilot";
import {
  rolloutPolicyInput,
  RolloutBudgetPause,
  isBusinessHold,
  type RolloutPolicy,
} from "./client-rollout-model";
import {
  readRolloutContactPage,
  fetchRolloutCustomer,
  fetchRolloutOrders,
  classifyRolloutContact,
  isRolloutThrottled,
} from "./client-rollout-source";

export async function clientRolloutReady() {
  const [r] =
    await getSql()`SELECT to_regclass('gyvft_customer_rollout') IS NOT NULL AS ready`;
  return !!r.ready;
}
export async function clientRolloutStatus() {
  const installed = await clientRolloutReady();
  if (!installed)
    return {
      installed: false,
      cronConfigured: !!process.env.CRON_SECRET,
      counts: null,
    };
  const settings = await rewardSettings();
  const [counts] =
    await getSql()`SELECT count(*)::int AS total,count(*) FILTER(WHERE state='imported')::int AS imported,
 count(*) FILTER(WHERE state='held')::int AS held,count(*) FILTER(WHERE state='error')::int AS errors,
 count(*) FILTER(WHERE state='ready' OR state='running')::int AS remaining,
 count(*) FILTER(WHERE email='')::int AS missing_email,count(*) FILTER(WHERE phone IS NULL)::int AS missing_phone,
 COALESCE(sum((result->>'available')::int),0)::int AS available,COALESCE(sum((result->>'pending')::int),0)::int AS pending FROM gyvft_customer_rollout`;
  return {
    installed: true,
    cronConfigured: !!process.env.CRON_SECRET,
    scanAfter: settings.client_scan_cursor || null,
    scanComplete: !!settings.client_scan_completed_at,
    enabled: !!settings.client_import_enabled,
    policy: {
      businessHoldPaise: Number(settings.business_hold_paise || 2500000),
    },
    counts,
  };
}
export async function beginClientRollout(raw: unknown) {
  const policy = rolloutPolicyInput.parse(raw);
  await runPendingMigrations(getSql(), undefined, "customer-rollout");
  await pilotStatus();
  await withTransaction(async (tx) => {
    const [settings] =
      await tx`SELECT * FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    if (
      settings.lease_until &&
      new Date(settings.lease_until).getTime() > Date.now()
    )
      throw rewardConflict(
        "A rewards scan is running. Retry the import after it finishes.",
      );
    if (
      settings.client_import_enabled &&
      Number(settings.business_hold_paise) !== policy.businessHoldPaise
    )
      throw rewardConflict(
        "The business cutoff is locked for this batch. Finish or review the held list before changing it.",
      );
    await tx`UPDATE gyvft_reward_settings SET client_import_enabled=true,business_hold_paise=${policy.businessHoldPaise},revision=revision+1 WHERE id=true`;
    await tx`UPDATE gyvft_customer_rollout SET state='ready',last_error=NULL WHERE state='error'`;
  });
  return clientRolloutStatus();
}
async function activePolicy(): Promise<RolloutPolicy> {
  const s = await rewardSettings();
  if (!s.client_import_enabled || !(await clientRolloutReady()))
    throw rewardConflict("Start the client import from Operations first.");
  return rolloutPolicyInput.parse({
    businessHoldPaise: Number(s.business_hold_paise),
  });
}
export async function scanClientRollout(after: string | null) {
  const policy = await activePolicy();
  const before = await rewardSettings();
  if (before.client_scan_completed_at)
    return { processed: 0, more: false, after: null };
  if ((before.client_scan_cursor || null) !== after)
    throw rewardConflict("Scan progress changed. Resume the saved batch.");
  const page = await readRolloutContactPage(after);
  const seen = new Set<string>();
  await withTransaction(async (tx) => {
    const [current] =
      await tx`SELECT * FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    if (
      current.revision !== before.revision ||
      (current.client_scan_cursor || null) !== after ||
      current.client_scan_completed_at
    )
      throw rewardConflict("Scan progress changed. Resume the saved batch.");
    for (const native of page.nodes) {
      if (seen.has(native.id))
        throw rewardConflict("Repeated native customer. Retry this page.");
      seen.add(native.id);
      const c = classifyRolloutContact(native, policy),
        hash = fingerprint({ native, policy });
      const state = isBusinessHold(c.flags) ? "held" : "ready";
      await tx`INSERT INTO gyvft_customer_rollout(customer_id,name,email,phone,flags,source,source_hash,state)
    VALUES(${c.customerId},${c.name},${c.email},${c.phone},${c.flags},${tx.json(JSON.parse(JSON.stringify(native)))},${hash},${state})
    ON CONFLICT(customer_id) DO UPDATE SET name=excluded.name,email=excluded.email,phone=excluded.phone,flags=excluded.flags,source=excluded.source,seen_at=now(),
    source_hash=excluded.source_hash,state=CASE WHEN gyvft_customer_rollout.source_hash=excluded.source_hash THEN gyvft_customer_rollout.state ELSE excluded.state END,
    attempt_id=CASE WHEN gyvft_customer_rollout.source_hash=excluded.source_hash THEN gyvft_customer_rollout.attempt_id ELSE gen_random_uuid() END,
    result=CASE WHEN gyvft_customer_rollout.source_hash=excluded.source_hash THEN gyvft_customer_rollout.result ELSE NULL END
    WHERE gyvft_customer_rollout.state!='running' OR gyvft_customer_rollout.lease_until<now()`;
    }
    await tx`UPDATE gyvft_reward_settings SET client_scan_cursor=${page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null},client_scan_completed_at=${page.pageInfo.hasNextPage ? null : new Date()} WHERE id=true`;
  });
  return {
    processed: page.nodes.length,
    more: page.pageInfo.hasNextPage,
    after: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
  };
}
export async function clientRolloutReport(
  filter = "all",
  after: string | null = null,
) {
  if (!(await clientRolloutReady())) return { rows: [], after: null };
  const rows =
    await getSql()`SELECT customer_id,name,email,phone,flags,state,result,last_error,account_id FROM gyvft_customer_rollout
 WHERE (${after}::text IS NULL OR customer_id>${after})
 AND (${filter}='all' OR (${filter}='contacts' AND (email='' OR phone IS NULL)) OR (${filter}='held' AND state='held') OR (${filter}='errors' AND state='error'))
 ORDER BY customer_id LIMIT 101`;
  return {
    rows: rows.slice(0, 100),
    after: rows.length > 100 ? String(rows[99].customer_id) : null,
  };
}
async function importClient(id: string, attempt: string, deadline: number) {
  const policy = await activePolicy();
  const native = await fetchRolloutCustomer(id, deadline),
    c = classifyRolloutContact(native, policy);
  if (isBusinessHold(c.flags)) {
    await getSql()`UPDATE gyvft_customer_rollout SET state='held',name=${c.name},email=${c.email},phone=${c.phone},flags=${c.flags},lease_until=NULL WHERE customer_id=${id} AND attempt_id=${attempt}::uuid`;
    return;
  }
  if (Date.now() >= deadline) throw new RolloutBudgetPause();
  const orders = await fetchRolloutOrders(id, deadline);
  if (Date.now() >= deadline) throw new RolloutBudgetPause();
  const fresh = classifyRolloutContact(
    await fetchRolloutCustomer(id, deadline),
    policy,
  );
  if (fingerprint(fresh) !== fingerprint(c))
    throw rewardConflict(
      "Customer details changed during import. Retry this client.",
    );
  if (Date.now() >= deadline) throw new RolloutBudgetPause();
  const settings = await rewardSettings();
  if (
    c.email &&
    orders.some(
      (o) =>
        o.customer?.defaultEmailAddress?.emailAddress.trim().toLowerCase() !==
        c.email,
    )
  )
    throw rewardConflict(
      "The customer's email changed during the order check. Retry this client.",
    );
  const password = c.email
    ? await hashCustomerPassword(newOpaqueToken())
    : null;
  await withTransaction(async (tx) => {
    await tx`SELECT id FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    const [row] =
      await tx`SELECT * FROM gyvft_customer_rollout WHERE customer_id=${id} FOR UPDATE`;
    if (!row || row.attempt_id !== attempt)
      throw rewardConflict("Import source changed. Retry the customer.");
    if (row.state === "imported") return;
    const customer = { shopifyCustomerId: id, email: c.email, name: c.name };
    const check = await stageAndPreview(
      tx,
      customer,
      orders,
      settings,
      undefined,
      policy,
    );
    let accountId = check.account?.id || null;
    if (c.email && !accountId) {
      const [created] =
        await tx`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES(${c.email},${password!}) ON CONFLICT(email) DO NOTHING RETURNING id`;
      if (!created)
        throw rewardConflict(
          "A customer account was created concurrently. Retry to preserve that account.",
        );
      accountId = created.id;
      await tx`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${accountId}::uuid,${c.name})`;
    }
    if (accountId)
      await tx`INSERT INTO gyvft_operations_intakes(id,account_id,created_account,input_hash) VALUES(${attempt}::uuid,${accountId}::uuid,${!check.account},${check.hash})`;
    const ids = check.snapshot.candidates.map((o) => String(o.id));
    await authoriseAndReconcile(tx, id, ids);
    const balance = await walletTotals(tx, id);
    const result = {
      accountId,
      createdAccount: !!accountId && !check.account,
      available: balance.available,
      pending: check.preview.pendingPoints,
      totalPoints: balance.available + check.preview.pendingPoints,
      orders: orders.length,
      excluded: check.preview.excluded,
      heldOrders: check.preview.review,
      noPurchase: orders.length === 0,
      rate: 50,
    };
    await tx`INSERT INTO gyvft_reward_imports(id,state,fingerprint,order_ids,order_count,points,applied_at) VALUES(${attempt}::uuid,'applied',${check.hash},${ids},${ids.length},${result.totalPoints},now())`;
    await tx`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${id},'client-import',0,${attempt},'Owner-authorised retail client import; delivery hold, business exclusions and manual adjustments preserved.')`;
    await tx`UPDATE gyvft_customer_rollout SET name=${c.name},email=${c.email},phone=${c.phone},flags=${c.flags},state='imported',account_id=${accountId}::uuid,result=${tx.json(result)},lease_until=NULL,last_error=NULL,completed_at=now() WHERE customer_id=${id}`;
  });
}
export async function processClientRollout(budgetMs = 35000) {
  await activePolicy();
  if (!(await rewardSettings()).client_scan_completed_at)
    throw rewardConflict("Finish the contact scan before importing orders.");
  const started = Date.now();
  let processed = 0;
  while (
    Date.now() - started < Math.max(1, budgetMs - 15000) &&
    processed < 20
  ) {
    const rows =
      await getSql()`UPDATE gyvft_customer_rollout SET state='running',lease_until=now()+interval '90 seconds'
   WHERE customer_id=(SELECT customer_id FROM gyvft_customer_rollout WHERE state='ready' OR (state='running' AND lease_until<now()) ORDER BY customer_id LIMIT 1 FOR UPDATE SKIP LOCKED)
   RETURNING customer_id,attempt_id`;
    if (!rows.length) break;
    const r = rows[0];
    try {
      await importClient(
        String(r.customer_id),
        String(r.attempt_id),
        started + budgetMs,
      );
    } catch (e) {
      if (isRolloutThrottled(e) || e instanceof RolloutBudgetPause) {
        await getSql()`UPDATE gyvft_customer_rollout SET state='ready',lease_until=NULL,last_error=NULL WHERE customer_id=${r.customer_id} AND attempt_id=${r.attempt_id} AND state='running'`;
        return {
          processed,
          retryAfterMs: 12000,
          ...(await clientRolloutStatus()),
        };
      }
      await getSql()`UPDATE gyvft_customer_rollout SET state='error',lease_until=NULL,last_error=${e instanceof Error ? e.message.slice(0, 500) : "Import could not be confirmed; retry this customer."} WHERE customer_id=${r.customer_id} AND attempt_id=${r.attempt_id} AND state='running'`;
    }
    processed++;
  }
  return { processed, ...(await clientRolloutStatus()) };
}

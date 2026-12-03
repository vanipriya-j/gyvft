import "server-only";
import type { Sql } from "postgres";
import { getSql, withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { fingerprint, walletTotals } from "@/lib/rewards/store";
import {
  sealOperationsValue,
  openOperationsValue,
} from "@/lib/security/operations-values";
import { isDemoAccount } from "./demo-accounts";
import {
  accountMergeInput,
  type AccountMergeInput,
  type AccountMergePreview,
} from "./account-merge-model";
import { mergeOperation } from "./account-merge-records";
const purpose = "gyvft:customer-email-merge:v1";
const conflict = (s: string) => new AppError("CONFLICT", s);
const inputHash = (i: AccountMergeInput) =>
  fingerprint({
    keepId: i.keepId,
    duplicateId: i.duplicateId,
    keepEmail: i.keepEmail,
  });
export async function accountMergeReady(tx: Sql = getSql()) {
  const [r] =
    await tx`SELECT to_regclass('gyvft_customer_accounts') IS NOT NULL AND to_regclass('gyvft_customer_profiles') IS NOT NULL AND to_regclass('gyvft_customer_events') IS NOT NULL AND to_regclass('gyvft_operations_intakes') IS NOT NULL AND to_regclass('gyvft_customer_setup_emails') IS NOT NULL AS ready`;
  return !!r?.ready;
}
const quoted = (s: string) => '"' + s.replaceAll('"', '""') + '"';
/** Unknown/new relationships fail closed rather than leaving hidden customer data behind. */
async function additionalActivity(tx: Sql, id: string) {
  const supported = new Set([
    "customer_projects.customer_account_id",
    "gyvft_customer_profiles.account_id",
    "gyvft_customer_events.account_id",
    "gyvft_operations_intakes.account_id",
    "gyvft_customer_setup_emails.account_id",
    "gyvft_customer_sessions.account_id",
    "gyvft_customer_password_resets.account_id",
    "gyvft_reward_wallets.account_id",
    "gyvft_reward_verifications.account_id",
    "gyvft_customer_mail.account_id",
  ]);
  const references =
    await tx`SELECT n.nspname AS schema,t.relname AS name,a.attname AS column, n.oid=owner.relnamespace AS same_schema FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_class owner ON owner.oid=c.confrelid JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey) WHERE c.contype='f' AND c.confrelid='gyvft_customer_accounts'::regclass ORDER BY n.nspname,t.relname,a.attname`;
  const guarded = references.filter(
    (r) => !r.same_schema || !supported.has(`${r.name}.${r.column}`),
  );
  if (!guarded.length) return false;
  const union = guarded
    .map(
      (r) =>
        `SELECT 1 FROM ${quoted(String(r.schema))}.${quoted(String(r.name))} WHERE ${quoted(String(r.column))}=$1::uuid`,
    )
    .join(" UNION ALL ");
  const [r] = await tx.unsafe(`SELECT EXISTS(${union}) AS present`, [id]);
  return !!r.present;
}
async function inspect(tx: Sql, input: AccountMergeInput, lock = false) {
  if (!(await accountMergeReady(tx)))
    throw new AppError(
      "SETUP_REQUIRED",
      "Normal Operations customer storage is required for this repair.",
    );
  if ([input.keepId, input.duplicateId].some(isDemoAccount))
    throw conflict("Sample accounts cannot be merged with real customers.");
  const accounts =
    await tx`SELECT a.*,to_jsonb(a)->>'shopify_customer_id' AS native_id FROM gyvft_customer_accounts a WHERE id=ANY(${[input.keepId, input.duplicateId]}::uuid[]) ORDER BY id ${tx.unsafe(lock ? "FOR UPDATE" : "")}`;
  const keep = accounts.find((a) => a.id === input.keepId),
    duplicate = accounts.find((a) => a.id === input.duplicateId);
  if (!keep || !duplicate)
    throw new AppError("NOT_FOUND", "Both customer accounts must exist.");
  if (keep.email !== input.keepEmail)
    throw conflict(
      "The email on the account to keep changed. Refresh and review again.",
    );
  if (!keep.is_active || !duplicate.is_active)
    throw conflict(
      "Choose two active accounts. A merged or disabled account cannot be merged again.",
    );
  const profiles =
    await tx`SELECT * FROM gyvft_customer_profiles WHERE account_id=ANY(${[input.keepId, input.duplicateId]}::uuid[]) ORDER BY account_id`;
  const profile = profiles.find((p) => p.account_id === input.duplicateId);
  const [activity] =
    await tx`SELECT EXISTS(SELECT 1 FROM gyvft_operations_intakes WHERE account_id=${input.duplicateId}::uuid AND created_account) AS prepared,(SELECT count(*)::int FROM gyvft_customer_sessions WHERE account_id=${input.duplicateId}::uuid) AS sessions,(SELECT count(*)::int FROM gyvft_customer_password_resets WHERE account_id=${input.duplicateId}::uuid AND used_at IS NOT NULL) AS password_uses`;
  const [optional] =
    await tx`SELECT to_regclass('gyvft_reward_wallets') IS NOT NULL AS rewards,to_regclass('gyvft_customer_mail') IS NOT NULL AS mail,to_regclass('gyvft_reward_verifications') IS NOT NULL AS verifications,to_regclass('gyvft_customer_notifications') IS NOT NULL AS notifications`;
  const emails =
    await tx`SELECT id,state,attempted_at FROM gyvft_customer_setup_emails WHERE account_id=${input.duplicateId}::uuid ORDER BY id ${tx.unsafe(lock ? "FOR UPDATE" : "")}`;
  const mail = optional.mail
    ? await tx`SELECT id,kind,state FROM gyvft_customer_mail WHERE account_id=${input.duplicateId}::uuid ORDER BY id`
    : [];
  const intakes =
    await tx`SELECT id,account_id,project_id,created_account,input_hash FROM gyvft_operations_intakes WHERE account_id=ANY(${[input.keepId, input.duplicateId]}::uuid[]) ORDER BY id`;
  const projects =
    await tx`SELECT * FROM customer_projects WHERE customer_account_id=${input.duplicateId}::uuid ORDER BY id ${tx.unsafe(lock ? "FOR UPDATE" : "")}`;
  const notifications = optional.notifications
    ? await tx`SELECT n.id,n.state,n.attempts FROM gyvft_customer_notifications n JOIN customer_projects p ON p.id=n.project_id WHERE p.customer_account_id=${input.duplicateId}::uuid AND n.destination='customer' AND n.state<>'sent' ORDER BY n.id ${tx.unsafe(lock ? "FOR UPDATE OF n" : "")}`
    : [];
  const nativeIds = accounts
    .map((a) => a.native_id)
    .filter(Boolean)
    .map(String);
  const wallets = optional.rewards
    ? await tx`SELECT * FROM gyvft_reward_wallets WHERE account_id=ANY(${[input.keepId, input.duplicateId]}::uuid[]) OR email=ANY(${[String(keep.email), String(duplicate.email)]}::text[]) OR customer_id=ANY(${nativeIds}::text[]) ORDER BY customer_id ${tx.unsafe(lock ? "FOR UPDATE" : "")}`
    : [];
  const allNativeIds = [
    ...new Set([...nativeIds, ...wallets.map((w) => String(w.customer_id))]),
  ];
  const blockers: string[] = [];
  if (!activity.prepared || activity.sessions || activity.password_uses)
    blockers.push(
      "The duplicate has already been used or was not an Operations-prepared account. This email-typo repair only merges an unclaimed duplicate.",
    );
  if (
    profile &&
    (profile.about ||
      profile.interests ||
      profile.avoid ||
      profile.share_profile)
  )
    blockers.push(
      "The duplicate contains personal profile details. They need a full data review before merging.",
    );
  if (await additionalActivity(tx, input.duplicateId))
    blockers.push(
      "The duplicate has planning, Circle or other customer activity. This repair will not transfer access or leave that activity behind.",
    );
  if (emails.some((e) => e.state === "pending" || e.state === "sending"))
    blockers.push(
      "An invitation is pending or being sent for the duplicate. Wait for that send to finish before merging.",
    );
  if (notifications.some((n) => n.state === "sending"))
    blockers.push(
      "A customer update for the duplicate is being sent. Finish its delivery check before merging.",
    );
  if (mail.some((m) => m.kind !== "invitation"))
    blockers.push(
      "The duplicate already has welcome-mail activity and cannot use the unclaimed-account repair.",
    );
  if (
    accounts.some(
      (a) =>
        a.shopify_sync_state === "syncing" &&
        a.shopify_sync_attempted_at &&
        Date.now() - new Date(a.shopify_sync_attempted_at).getTime() <
          5 * 60000,
    )
  )
    blockers.push(
      "An Aarla customer sync is in progress. Wait for it to finish, then preview again.",
    );
  if (allNativeIds.length > 1 || wallets.length > 1)
    blockers.push(
      "These accounts link to different Aarla customers or rewards wallets. Their financial identities must be reconciled before this repair can merge them.",
    );
  if (
    wallets.some(
      (w) =>
        w.account_id &&
        ![input.keepId, input.duplicateId].includes(String(w.account_id)),
    )
  )
    blockers.push(
      "A rewards wallet is linked to a third account. It cannot be moved by this repair.",
    );
  const wallet = wallets.length === 1 ? wallets[0] : null;
  const balances = wallet
    ? await walletTotals(tx, String(wallet.customer_id))
    : null;
  const rewardFacts = wallet
    ? await tx`SELECT (SELECT jsonb_agg(to_jsonb(l) ORDER BY order_id) FROM gyvft_reward_lots l WHERE customer_id=${wallet.customer_id}) AS lots,(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM gyvft_reward_coupons c WHERE customer_id=${wallet.customer_id}) AS coupons`
    : [];
  const reverifyRewards =
    !!wallet &&
    (wallet.account_id !== input.keepId || wallet.email !== input.keepEmail);
  const summary = {
    keep: {
      id: input.keepId,
      email: String(keep.email),
      name: String(
        profiles.find((p) => p.account_id === input.keepId)?.name || "",
      ),
    },
    duplicate: {
      id: input.duplicateId,
      email: String(duplicate.email),
      name: String(profile?.name || ""),
    },
    projects: projects.length,
    invitations: mail.length || emails.length,
    heldNotifications: notifications.length,
    wallet:
      wallet && balances
        ? {
            id: String(wallet.customer_id),
            available: balances.available,
            reserved: balances.reserved,
            spent: balances.spent,
          }
        : null,
    reverifyRewards,
    blockers,
  };
  return {
    keep,
    duplicate,
    wallet,
    nativeId: allNativeIds.length === 1 ? allNativeIds[0] : null,
    summary,
    notificationIds: notifications.map((n) => String(n.id)),
    movedReferences: {
      projects: projects.map((p) => String(p.id)),
      intakes: intakes
        .filter((i) => i.account_id === input.duplicateId)
        .map((i) => ({
          id: String(i.id),
          createdAccount: !!i.created_account,
        })),
      invitations: mail.map((m) => String(m.id)),
    },
    hash: fingerprint({
      accounts,
      profiles,
      activity,
      optional,
      emails,
      mail,
      intakes,
      projects,
      wallets,
      rewardFacts,
      notifications,
      blockers,
    }),
  };
}
export async function previewAccountMerge(
  raw: unknown,
): Promise<AccountMergePreview> {
  const input = accountMergeInput.parse(raw);
  return withTransaction(async (tx) => {
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    const check = await inspect(tx, input);
    const token = check.summary.blockers.length
      ? ""
      : sealOperationsValue(
          JSON.stringify({
            input: inputHash(input),
            snapshot: check.hash,
            expires: Date.now() + 10 * 60000,
          }),
          purpose,
        );
    return { ...check.summary, token };
  });
}
export async function applyAccountMerge(raw: unknown, token: string) {
  const input = accountMergeInput.parse(raw);
  return withTransaction(async (tx) => {
    if (!(await accountMergeReady(tx)))
      throw new AppError(
        "SETUP_REQUIRED",
        "Customer repair storage is unavailable.",
      );
    await tx`SELECT id FROM gyvft_customer_accounts WHERE id=ANY(${[input.keepId, input.duplicateId]}::uuid[]) ORDER BY id FOR UPDATE`;
    const [receipt] =
      await tx`SELECT account_id,metadata FROM gyvft_customer_events WHERE event_type='setup.completed' AND request_id=${input.duplicateId}::uuid AND metadata->>'operation'=${mergeOperation} AND metadata->>'code'='CUSTOMER_EMAIL_MERGED'`;
    if (receipt) {
      if (
        receipt.account_id !== input.keepId ||
        receipt.metadata.inputHash !== inputHash(input)
      )
        throw conflict(
          "This duplicate was already merged into another customer.",
        );
      return {
        merged: true,
        replayed: true,
        message:
          "These accounts were already merged. No records or points were duplicated.",
      };
    }
    const [usedReference] =
      await tx`SELECT id FROM gyvft_customer_events WHERE id=${input.requestId}::uuid`;
    if (usedReference)
      throw conflict(
        "This action reference is already in use. Reopen the merge and preview it again.",
      );
    let proof: { input: string; snapshot: string; expires: number };
    try {
      proof = JSON.parse(openOperationsValue(token, purpose));
      if (
        proof.input !== inputHash(input) ||
        !Number.isFinite(proof.expires) ||
        proof.expires < Date.now() ||
        typeof proof.snapshot !== "string"
      )
        throw Error();
    } catch {
      throw conflict(
        "This merge preview changed or expired. Preview it again.",
      );
    }
    const check = await inspect(tx, input, true);
    if (check.summary.blockers.length)
      throw conflict(check.summary.blockers[0]);
    if (check.hash !== proof.snapshot)
      throw conflict(
        "Customer records or points changed. Preview the merge again.",
      );
    await tx`UPDATE customer_projects SET customer_account_id=${input.keepId}::uuid,customer_email=CASE WHEN customer_email=${check.duplicate.email} THEN ${input.keepEmail} ELSE customer_email END WHERE customer_account_id=${input.duplicateId}::uuid`;
    await tx`UPDATE gyvft_operations_intakes SET account_id=${input.keepId}::uuid,created_account=false WHERE account_id=${input.duplicateId}::uuid`;
    if (check.notificationIds.length)
      await tx`UPDATE gyvft_customer_notifications SET state='failed',attempts=8 WHERE id=ANY(${check.notificationIds}::uuid[])`;
    await tx`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${input.keepId}::uuid,${check.summary.duplicate.name}) ON CONFLICT(account_id) DO UPDATE SET name=CASE WHEN gyvft_customer_profiles.name='' THEN excluded.name ELSE gyvft_customer_profiles.name END`;
    const [optional] =
      await tx`SELECT to_regclass('gyvft_customer_mail') IS NOT NULL AS mail,to_regclass('gyvft_reward_verifications') IS NOT NULL AS verifications`;
    if (optional.mail)
      await tx`UPDATE gyvft_customer_mail SET account_id=${input.keepId}::uuid WHERE account_id=${input.duplicateId}::uuid AND kind='invitation'`;
    await tx`UPDATE gyvft_customer_events SET account_id=${input.keepId}::uuid WHERE account_id=${input.duplicateId}::uuid`;
    // Keep old mail recipients/bounce evidence intact; their reset tokens must never open the survivor.
    await tx`UPDATE gyvft_customer_password_resets SET used_at=COALESCE(used_at,now()) WHERE account_id=${input.duplicateId}::uuid`;
    if (optional.verifications)
      await tx`UPDATE gyvft_reward_verifications SET expires_at=LEAST(expires_at,now()) WHERE account_id=${input.duplicateId}::uuid AND used_at IS NULL`;
    if (check.wallet && check.summary.reverifyRewards)
      await tx`UPDATE gyvft_reward_wallets SET account_id=${input.keepId}::uuid,email=${input.keepEmail},verified_email=NULL,verified_at=NULL WHERE customer_id=${check.wallet.customer_id}`;
    if (check.nativeId && !check.keep.native_id)
      await tx`UPDATE gyvft_customer_accounts SET shopify_customer_id=${check.nativeId},shopify_sync_state='synced' WHERE id=${input.keepId}::uuid`;
    await tx`UPDATE gyvft_customer_accounts SET is_active=false,updated_at=now() WHERE id=${input.duplicateId}::uuid`;
    await tx`INSERT INTO gyvft_customer_events(id,event_type,account_id,request_id,metadata) VALUES(${input.requestId}::uuid,'setup.completed',${input.keepId}::uuid,${input.duplicateId}::uuid,${tx.json({ operation: mergeOperation, code: "CUSTOMER_EMAIL_MERGED", inputHash: inputHash(input), snapshotFingerprint: check.hash, moved: check.movedReferences, projects: check.summary.projects, reverifyRewards: check.summary.reverifyRewards })})`;
    return {
      merged: true,
      replayed: false,
      reverifyRewards: check.summary.reverifyRewards,
      message:
        "Accounts merged. The kept login and recorded rewards are preserved. The duplicate is archived, and old invitation links are disabled.",
    };
  });
}

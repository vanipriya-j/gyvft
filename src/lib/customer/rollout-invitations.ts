import "server-only";
import { z } from "zod";
import type { Sql } from "postgres";
import { getSql, withTransaction } from "@/lib/database/client";
import { runPendingMigrations } from "@/lib/database/migrations";
import { AppError } from "@/lib/errors/app-error";
import { demoAccountIds } from "./demo-accounts";
import { mergedAccountFilter } from "./account-merge-records";
import { onboardingReady } from "./onboarding";
import { sendOperationsSetupEmail } from "./operations-intake";
import {
  rolloutInvitationsReady,
  AutomaticInvitationSkipped,
} from "./rollout-invitation-guard";
import { setupInvitationEmail } from "./email-layout";
import {
  fetchRolloutInvitationContacts,
  classifyRolloutContact,
} from "@/lib/rewards/client-rollout-source";
import { isBusinessHold } from "@/lib/rewards/client-rollout-model";
export const invitationAutomationInput = z
  .object({
    dailyLimit: z.number().int().min(1).max(1000).default(50),
    audienceLimit: z.number().int().min(1).max(10000).nullable().default(null),
  })
  .strict();
const flags =
  "ARRAY['known_business','business_review','large_total_hold','currency_review']::text[]";
const dayStart =
  "(date_trunc('day',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')";
async function ready(tx: Sql) {
  const [r] =
    await tx`SELECT to_regclass('gyvft_customer_rollout') IS NOT NULL AS ready`;
  return !!r.ready && (await onboardingReady(tx));
}
async function eligible(tx: Sql, installed: boolean) {
  const merged = await mergedAccountFilter(tx);
  const [campaigns] =
    await tx`SELECT to_regclass('gyvft_campaign_recipients') IS NOT NULL AS ready`;
  return `r.state='imported' AND r.account_id=a.id AND a.is_active AND a.email=r.email AND r.email<>''
 AND NOT(a.id=ANY(ARRAY[${demoAccountIds.map((id) => "'" + id + "'::uuid").join(",")}]::uuid[])) ${merged}
 AND NOT(r.flags && ${flags}) AND r.source->'defaultEmailAddress'->>'marketingState'='SUBSCRIBED'
 AND EXISTS(SELECT 1 FROM gyvft_operations_intakes i WHERE i.account_id=a.id AND i.created_account)
 AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets p WHERE p.account_id=a.id AND p.used_at IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM gyvft_customer_onboarding b WHERE b.account_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM gyvft_customer_setup_emails e WHERE e.recipient=a.email ${installed ? "AND e.id<>r.invite_id" : ""})
 AND NOT EXISTS(SELECT 1 FROM gyvft_customer_mail m WHERE m.recipient=a.email AND m.kind='invitation' ${installed ? "AND m.id<>r.invite_id" : ""})
 AND NOT EXISTS(SELECT 1 FROM gyvft_customer_mail m WHERE m.recipient=a.email AND (m.bounced_at IS NOT NULL OR m.complained_at IS NOT NULL OR m.suppressed_at IS NOT NULL))
 ${campaigns.ready ? "AND NOT EXISTS(SELECT 1 FROM gyvft_campaign_recipients c WHERE c.recipient=a.email AND (c.bounced_at IS NOT NULL OR c.complained_at IS NOT NULL OR c.suppressed_at IS NOT NULL))" : ""}`;
}
export async function rolloutInvitationPreview(raw: unknown = {}) {
  const input = invitationAutomationInput.parse(raw),
    sql = getSql();
  if (!(await ready(sql))) return { ready: false, eligible: 0, customers: [] };
  const installed = await rolloutInvitationsReady(sql),
    where = await eligible(sql, installed);
  const rows = await sql.unsafe(
    `SELECT r.customer_id,r.name,a.email,count(*) OVER()::int AS total FROM gyvft_customer_rollout r JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE ${where} ${installed ? "AND r.invite_state='not_queued'" : ""} ORDER BY r.customer_id LIMIT ${Math.min(input.audienceLimit || 10, 10)}`,
  );
  const [used] = installed
    ? await sql`SELECT count(*)::int AS n FROM gyvft_customer_rollout WHERE invite_state<>'not_queued'`
    : [{ n: 0 }];
  const slots =
    input.audienceLimit === null
      ? null
      : Math.max(0, input.audienceLimit - Number(used.n));
  const count = Number(rows[0]?.total || 0),
    origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.gyvft.com";
  return {
    ready: true,
    eligible: slots === null ? count : Math.min(count, slots),
    totalEligible: count,
    customers: rows
      .slice(0, slots === null ? 10 : Math.min(10, slots))
      .map((r) => ({ name: r.name, email: r.email })),
    email: setupInvitationEmail(
      new URL("/account/login?setup=preview", origin).href,
      "7 days after sending",
      origin,
    ),
  };
}
export async function rolloutInvitationStatus() {
  const sql = getSql(),
    installed = await rolloutInvitationsReady(sql),
    isReady = await ready(sql);
  const base = {
    installed,
    paused: false,
    ready: isReady,
    cronConfigured: !!process.env.CRON_SECRET?.trim(),
    mailConfigured: !!process.env.RESEND_API_KEY?.trim(),
  };
  if (!installed || !isReady)
    return {
      ...base,
      enabled: false,
      dailyLimit: 50,
      audienceLimit: null,
      frozen: false,
      pausedUntil: null,
      lastError: null,
      counts: null,
      rows: [],
    };
  const [settings] =
    await sql`SELECT invite_enabled,invite_daily_limit,invite_audience_limit,invite_audience_before,invite_pause_until,invite_last_error FROM gyvft_reward_settings WHERE id=true`;
  const [counts] =
    await sql.unsafe(`SELECT count(*) FILTER(WHERE r.invite_state IN ('pending','sending') AND e.state IS DISTINCT FROM 'sent')::int AS queued,
 count(*) FILTER(WHERE r.invite_state='accepted' OR e.state='sent')::int AS sent,count(*) FILTER(WHERE m.delivered_at IS NOT NULL)::int AS delivered,
 count(*) FILTER(WHERE m.opened_at IS NOT NULL)::int AS opened,count(*) FILTER(WHERE m.clicked_at IS NOT NULL)::int AS clicked,
 count(*) FILTER(WHERE b.account_id IS NOT NULL)::int AS activated,count(*) FILTER(WHERE r.invite_state='skipped')::int AS skipped,
 count(*) FILTER(WHERE r.invite_state='held' AND e.state IS DISTINCT FROM 'sent')::int AS held,
 count(*) FILTER(WHERE r.invite_attempted_at>=${dayStart} OR (r.invite_state='sending' AND r.invite_lease_until>now()))::int AS used_today
 FROM gyvft_customer_rollout r LEFT JOIN gyvft_customer_setup_emails e ON e.id=r.invite_id LEFT JOIN gyvft_customer_mail m ON m.id=r.invite_id LEFT JOIN gyvft_customer_onboarding b ON b.account_id=r.account_id WHERE r.invite_state<>'not_queued'`);
  const rows =
    await sql`SELECT r.customer_id,r.name,r.email,r.invite_state,r.invite_reason,e.state AS email_state,e.sent_at,m.delivered_at,m.opened_at,m.clicked_at FROM gyvft_customer_rollout r LEFT JOIN gyvft_customer_setup_emails e ON e.id=r.invite_id LEFT JOIN gyvft_customer_mail m ON m.id=r.invite_id WHERE r.invite_state<>'not_queued' ORDER BY (r.invite_state='held') DESC,r.invite_attempted_at DESC NULLS LAST,r.customer_id LIMIT 25`;
  return {
    ...base,
    enabled: !!settings.invite_enabled,
    dailyLimit: settings.invite_daily_limit,
    audienceLimit: settings.invite_audience_limit,
    frozen: !!settings.invite_audience_before,
    pausedUntil: settings.invite_pause_until,
    paused:
      !!settings.invite_pause_until &&
      new Date(settings.invite_pause_until).getTime() > Date.now(),
    lastError: settings.invite_last_error,
    counts,
    rows: [...rows],
  };
}
async function enqueueInvitations(tx: Sql) {
  const [s] =
    await tx`SELECT * FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
  if (!s.invite_enabled) return;
  const [used] =
    await tx`SELECT count(*)::int AS n FROM gyvft_customer_rollout WHERE invite_state<>'not_queued'`;
  const limit =
    s.invite_audience_limit === null
      ? 10000
      : Math.max(0, Number(s.invite_audience_limit) - Number(used.n));
  if (!limit) return;
  const where = await eligible(tx, true);
  await tx`UPDATE gyvft_customer_rollout SET invite_state='pending',invite_reason=NULL WHERE customer_id IN (SELECT r.customer_id FROM gyvft_customer_rollout r JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE ${tx.unsafe(where)} AND r.invite_state='not_queued' AND r.seen_at<=${s.invite_audience_before} ORDER BY r.customer_id LIMIT ${limit})`;
}
export async function enableRolloutInvitations(raw: unknown) {
  const input = invitationAutomationInput.parse(raw),
    sql = getSql();
  if (!process.env.CRON_SECRET?.trim() || !process.env.RESEND_API_KEY?.trim())
    throw new AppError(
      "SETUP_REQUIRED",
      "Connect email sending and the hosting cron setting before enabling automatic invitations.",
    );
  if (!(await ready(sql)))
    throw new AppError(
      "SETUP_REQUIRED",
      "Import the Aarla client inventory and activate onboarding tracking first.",
    );
  const [source] =
    await sql`SELECT client_scan_completed_at FROM gyvft_reward_settings WHERE id=true`;
  if (!source.client_scan_completed_at)
    throw new AppError(
      "CONFLICT",
      "Finish the Aarla contact scan first; invitations can then follow each completed customer import.",
    );
  await runPendingMigrations(sql, undefined, "rollout-invitations");
  await withTransaction(async (tx) => {
    await tx`SELECT id FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    const [used] =
      await tx`SELECT count(*)::int AS n FROM gyvft_customer_rollout WHERE invite_state<>'not_queued'`;
    if (input.audienceLimit !== null && input.audienceLimit < Number(used.n))
      throw new AppError(
        "CONFLICT",
        "Audience size cannot be smaller than the customers already queued. Pause automation to stop new sends.",
      );
    await tx`UPDATE gyvft_reward_settings SET invite_enabled=true,invite_daily_limit=${input.dailyLimit},invite_audience_limit=${input.audienceLimit},invite_audience_before=COALESCE(invite_audience_before,now()),invite_last_error=NULL WHERE id=true`;
    await enqueueInvitations(tx);
  });
  return rolloutInvitationStatus();
}
export async function pauseRolloutInvitations() {
  if (await rolloutInvitationsReady(getSql()))
    await getSql()`UPDATE gyvft_reward_settings SET invite_enabled=false WHERE id=true`;
  return rolloutInvitationStatus();
}
export async function processRolloutInvitations(budgetMs = 40000) {
  const sql = getSql(),
    started = Date.now();
  let sent = 0,
    processed = 0;
  if (!(await rolloutInvitationsReady(sql)) || !(await ready(sql)))
    return { processed, sent, more: false };
  const jobs = await withTransaction(async (tx) => {
    const [s] =
      await tx`SELECT * FROM gyvft_reward_settings WHERE id=true FOR UPDATE`;
    if (
      !s.invite_enabled ||
      (s.invite_pause_until &&
        new Date(s.invite_pause_until).getTime() > Date.now())
    )
      return [];
    await enqueueInvitations(tx);
    const [used] = await tx.unsafe(
      `SELECT count(*)::int AS n FROM gyvft_customer_rollout WHERE invite_attempted_at>=${dayStart} OR (invite_state='sending' AND invite_lease_until>now())`,
    );
    const limit = Math.min(
      25,
      Math.max(0, Number(s.invite_daily_limit) - Number(used.n)),
    );
    if (!limit) return [];
    return tx`UPDATE gyvft_customer_rollout SET invite_state='sending',invite_lease_until=now()+interval '90 seconds' WHERE customer_id IN (SELECT customer_id FROM gyvft_customer_rollout WHERE (invite_state='pending' OR (invite_state='sending' AND invite_lease_until<now())) AND (invite_next_at IS NULL OR invite_next_at<=now()) ORDER BY customer_id LIMIT ${limit} FOR UPDATE SKIP LOCKED) RETURNING customer_id,account_id,email,invite_id,invite_first_attempt_at,invite_attempts`;
  });
  if (!jobs.length)
    return {
      processed,
      sent,
      more: false,
      ...(await rolloutInvitationStatus()),
    };
  try {
    const native = await fetchRolloutInvitationContacts(
      jobs.map((j) => String(j.customer_id)),
    );
    await sql`UPDATE gyvft_reward_settings SET invite_pause_until=NULL,invite_last_error=NULL WHERE id=true AND invite_enabled AND (invite_pause_until IS NULL OR invite_pause_until<=now())`;
    for (const j of jobs) {
      if (Date.now() - started > Math.max(1, budgetMs - 15000)) break;
      if (processed) await new Promise((r) => setTimeout(r, 600));
      const [s] =
        await sql`SELECT invite_enabled,business_hold_paise,invite_pause_until FROM gyvft_reward_settings WHERE id=true`;
      if (
        !s.invite_enabled ||
        (s.invite_pause_until &&
          new Date(s.invite_pause_until).getTime() > Date.now())
      )
        break;
      const [receipt] =
        await sql`SELECT state FROM gyvft_customer_setup_emails WHERE id=${j.invite_id}::uuid`;
      if (receipt?.state === "sent") {
        await sql`UPDATE gyvft_customer_rollout SET invite_state='accepted',invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
        processed++;
        continue;
      }
      let reason: string | null = null;
      const n = native.get(String(j.customer_id));
      if (!n) reason = "Aarla customer could not be confirmed.";
      else {
        try {
          const c = classifyRolloutContact(n, {
            businessHoldPaise: Number(s.business_hold_paise || 2500000),
          });
          if (c.email !== j.email)
            reason = "Email changed or is invalid; review this contact.";
          else if (isBusinessHold(c.flags))
            reason =
              "Business or large-spend hold; not included in retail invitations.";
          else if (n.defaultEmailAddress?.marketingState !== "SUBSCRIBED")
            reason = "Aarla email preference does not permit this invitation.";
        } catch {
          reason =
            "Aarla contact details need review before this invitation can be sent.";
        }
      }
      if (reason) {
        await sql`UPDATE gyvft_customer_rollout SET invite_state='skipped',invite_reason=${reason},invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
        processed++;
        continue;
      }
      if (
        Number(j.invite_attempts) >= 6 ||
        (j.invite_first_attempt_at &&
          Date.now() - new Date(j.invite_first_attempt_at).getTime() >
            23 * 3600000)
      ) {
        await sql`UPDATE gyvft_customer_rollout SET invite_state='held',invite_reason='The safe provider retry window ended. Review this invitation before sending again.',invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
        processed++;
        continue;
      }
      await sql`UPDATE gyvft_customer_rollout SET invite_attempts=invite_attempts+1,invite_first_attempt_at=COALESCE(invite_first_attempt_at,now()),invite_attempted_at=now() WHERE invite_id=${j.invite_id}`;
      try {
        const r = await sendOperationsSetupEmail(
          String(j.account_id),
          String(j.invite_id),
          { recipient: String(j.email) },
        );
        if (r.state === "sent") {
          await sql`UPDATE gyvft_customer_rollout SET invite_state='accepted',invite_reason=NULL,invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
          sent++;
        } else {
          const code = "failure_code" in r ? String(r.failure_code) : "SENDING";
          const retry = [
            "SENDING",
            "EMAIL_SETUP_UNCONFIRMED",
            "EMAIL_TIMEOUT",
            "EMAIL_NETWORK_UNCERTAIN",
            "EMAIL_RESPONSE_UNCERTAIN",
            "EMAIL_HTTP_429",
            "EMAIL_HTTP_500",
            "EMAIL_HTTP_502",
            "EMAIL_HTTP_503",
            "EMAIL_HTTP_504",
          ].includes(code);
          await sql`UPDATE gyvft_customer_rollout SET invite_state=${retry ? "pending" : "held"},invite_reason=${r.message},invite_next_at=now()+interval '5 minutes',invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
          if (code === "EMAIL_DAILY_QUOTA") {
            await sql.unsafe(
              `UPDATE gyvft_reward_settings SET invite_pause_until=${dayStart}+interval '1 day',invite_last_error='Email provider daily allowance reached; remaining invitations resume after the next local day begins.' WHERE id=true`,
            );
            processed++;
            break;
          }
          if (
            [
              "EMAIL_MONTHLY_QUOTA",
              "EMAIL_CREDENTIAL_REJECTED",
              "EMAIL_HTTP_403",
            ].includes(code)
          ) {
            await sql`UPDATE gyvft_reward_settings SET invite_enabled=false,invite_last_error=${r.message} WHERE id=true`;
            processed++;
            break;
          }
        }
      } catch (e) {
        const skipped = e instanceof AutomaticInvitationSkipped;
        await sql`UPDATE gyvft_customer_rollout SET invite_state=${skipped ? "skipped" : "held"},invite_reason=${skipped ? e.message : "Invitation needs review; no automatic replacement email was created."},invite_lease_until=NULL WHERE invite_id=${j.invite_id}`;
      }
      processed++;
    }
  } catch {
    await sql`UPDATE gyvft_reward_settings SET invite_last_error='Invitation processing paused. Saved recipients and provider retry references are retained for recovery.' WHERE id=true`;
  } finally {
    await sql`UPDATE gyvft_customer_rollout SET invite_state='pending',invite_lease_until=NULL,invite_next_at=GREATEST(COALESCE(invite_next_at,now()),now()+interval '1 minute') WHERE invite_id=ANY(${jobs.map((j) => String(j.invite_id))}::uuid[]) AND invite_state='sending'`;
  }
  const status = await rolloutInvitationStatus();
  const [due] =
    await sql`SELECT EXISTS(SELECT 1 FROM gyvft_customer_rollout WHERE invite_state='pending' AND (invite_next_at IS NULL OR invite_next_at<=now())) AS ready`;
  const more =
    !!due.ready &&
    status.enabled &&
    !!status.counts &&
    Number(status.counts.used_today) < Number(status.dailyLimit) &&
    (!status.pausedUntil ||
      new Date(status.pausedUntil).getTime() <= Date.now());
  return { ...status, processed, sent, more };
}

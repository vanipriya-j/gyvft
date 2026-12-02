import "server-only";
import { randomUUID } from "node:crypto";
import { getSql, withTransaction } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
import { trackedEmailLinks } from "@/lib/customer/email-tracking";
import { runPendingMigrations } from "@/lib/database/migrations";
import { campaignInput, newYearCampaign } from "./model";
import { campaignStorageReady } from "./storage";
import { campaignEmail } from "./email";
import { claimCampaignPoints } from "./credits";
import { sendCampaignBatch } from "./transport";

const origin = () =>
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.gyvft.com";
export async function activateCampaigns() {
  await runPendingMigrations(getSql(), undefined, "campaigns");
  return { installed: true };
}
export async function previewCampaign(raw: unknown) {
  const input = campaignInput.parse(raw);
  const sql = getSql();
  const [count] =
    await sql`SELECT count(*)::int AS accounts FROM gyvft_customer_accounts WHERE is_active AND created_at<${input.audienceCutoff}::timestamptz AND NOT(id=ANY(${demoAccountIds}::uuid[]))`;
  const expires = new Date(
    new Date(input.scheduledAt).getTime() + 365 * 86400000,
  ).toISOString();
  return {
    accounts: Number(count.accounts),
    totalPoints: Number(count.accounts) * input.points,
    email: campaignEmail(input, origin(), expires),
  };
}
export async function scheduleCampaign(raw: unknown) {
  const input = campaignInput.parse(raw);
  if (!process.env.RESEND_API_KEY?.trim() || !process.env.CRON_SECRET?.trim())
    throw new AppError(
      "SETUP_REQUIRED",
      "Connect email sending and scheduled processing before scheduling a campaign.",
    );
  return withTransaction(async (tx) => {
    if (!(await campaignStorageReady(tx)))
      throw new AppError(
        "SETUP_REQUIRED",
        "Enable campaigns in this screen first.",
      );
    const [prior] =
      await tx`SELECT * FROM gyvft_customer_campaigns WHERE id=${input.id}::uuid`;
    if (prior) {
      if (
        prior.name !== input.name ||
        prior.subject !== input.subject ||
        prior.message !== input.message ||
        Number(prior.points) !== input.points ||
        new Date(prior.audience_cutoff).getTime() !==
          new Date(input.audienceCutoff).getTime() ||
        new Date(prior.scheduled_at).getTime() !==
          new Date(input.scheduledAt).getTime()
      )
        throw new AppError(
          "CONFLICT",
          "This campaign reference is already in use. Create a new campaign.",
        );
      return { id: input.id, state: prior.state, replayed: true };
    }
    if (new Date(input.scheduledAt).getTime() < Date.now() + 60000)
      throw new AppError(
        "VALIDATION_ERROR",
        "Choose a send time at least one minute in the future.",
      );
    await tx`INSERT INTO gyvft_customer_campaigns(id,name,subject,message,points,audience_cutoff,scheduled_at) VALUES(${input.id}::uuid,${input.name},${input.subject},${input.message},${input.points},${input.audienceCutoff},${input.scheduledAt})`;
    return { id: input.id, state: "scheduled", replayed: false };
  });
}
export async function cancelCampaign(id: string) {
  const rows =
    await getSql()`UPDATE gyvft_customer_campaigns SET state='cancelled' WHERE id=${id}::uuid AND state='scheduled' AND frozen_at IS NULL RETURNING id`;
  if (!rows.length)
    throw new AppError(
      "CONFLICT",
      "Only a campaign that has not started can be cancelled.",
    );
  return { cancelled: true };
}
export async function campaignReport(id?: string, page = 0) {
  const sql = getSql();
  const installed = await campaignStorageReady(sql);
  if (!installed)
    return {
      installed: false,
      campaigns: [],
      recipients: [],
      recipe: newYearCampaign,
    };
  const campaigns = await sql`SELECT c.*,c.scheduled_at<=now() AS due,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id) AS accounts,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.credited_at IS NOT NULL) AS credited,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.credited_at IS NULL AND r.skipped_at IS NULL AND r.expires_at>now()) AS awaiting_connection,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND (r.accepted_at IS NOT NULL OR r.provider_id IS NOT NULL)) AS sent,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.delivered_at IS NOT NULL) AS delivered,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.opened_at IS NOT NULL) AS opened,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.clicked_at IS NOT NULL) AS clicked,
    (SELECT count(*)::int FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND (r.bounced_at IS NOT NULL OR r.failed_at IS NOT NULL OR r.complained_at IS NOT NULL OR r.suppressed_at IS NOT NULL)) AS mail_issues,
    (SELECT COALESCE(sum(l.spent),0)::int FROM gyvft_campaign_recipients r JOIN gyvft_reward_lots l ON l.order_id='gyvft://points/'||r.id::text WHERE r.campaign_id=c.id) AS used_points,
    (SELECT count(*)::int FROM gyvft_campaign_mail_batches b WHERE b.campaign_id=c.id AND b.state IN ('held','failed')) AS attention
    FROM gyvft_customer_campaigns c ORDER BY c.created_at DESC,c.id LIMIT 30`;
  const selected = id || campaigns[0]?.id;
  const recipients = selected
    ? await sql`SELECT r.id,r.recipient,r.points,r.credited_at,r.skipped_at,r.expires_at,r.expires_at<=now() AS expired,r.accepted_at,r.delivered_at,r.opened_at,r.clicked_at,r.bounced_at,r.failed_at,r.suppressed_at,b.state AS mail_state,b.error_code,COALESCE(l.spent,0) AS used_points FROM gyvft_campaign_recipients r LEFT JOIN gyvft_campaign_mail_batches b ON b.id=r.batch_id LEFT JOIN gyvft_reward_lots l ON l.order_id='gyvft://points/'||r.id::text WHERE r.campaign_id=${selected}::uuid ORDER BY r.recipient,r.id LIMIT 26 OFFSET ${page * 25}`
    : [];
  return {
    installed: true,
    campaigns,
    recipients: recipients.slice(0, 25),
    hasNext: recipients.length > 25,
    selected: selected || null,
    recipe: newYearCampaign,
    mailConfigured: !!process.env.RESEND_API_KEY?.trim(),
    cronConfigured: !!process.env.CRON_SECRET?.trim(),
  };
}
async function freezeAudience() {
  return withTransaction(async (tx) => {
    const [c] =
      await tx`SELECT * FROM gyvft_customer_campaigns WHERE state='scheduled' AND scheduled_at<=now() ORDER BY scheduled_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!c) return;
    await tx`INSERT INTO gyvft_campaign_recipients(campaign_id,account_id,recipient,points,expires_at) SELECT ${c.id}::uuid,a.id,a.email,${c.points},${c.scheduled_at}::timestamptz+interval '365 days' FROM gyvft_customer_accounts a WHERE a.is_active AND a.created_at<${c.audience_cutoff}::timestamptz AND NOT(a.id=ANY(${demoAccountIds}::uuid[])) ON CONFLICT DO NOTHING`;
    await tx`UPDATE gyvft_customer_campaigns SET state='running',frozen_at=now() WHERE id=${c.id}::uuid`;
  });
}
async function prepareBatch() {
  return withTransaction(async (tx) => {
    // Campaign row serializes batch membership; immutable payloads keep retries safe.
    const [c] =
      await tx`SELECT * FROM gyvft_customer_campaigns c WHERE state='running' AND EXISTS(SELECT 1 FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.batch_id IS NULL AND r.skipped_at IS NULL AND r.suppressed_at IS NULL) ORDER BY scheduled_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!c) return;
    await tx`UPDATE gyvft_campaign_recipients r SET skipped_at=now(),suppressed_at=now() FROM gyvft_customer_accounts a WHERE r.campaign_id=${c.id}::uuid AND r.account_id=a.id AND r.batch_id IS NULL AND (NOT a.is_active OR a.email<>r.recipient)`;
    await tx`UPDATE gyvft_campaign_recipients r SET suppressed_at=now() WHERE r.campaign_id=${c.id}::uuid AND r.batch_id IS NULL AND r.suppressed_at IS NULL AND (EXISTS(SELECT 1 FROM gyvft_customer_mail m WHERE m.recipient=r.recipient AND (m.bounced_at IS NOT NULL OR m.complained_at IS NOT NULL OR m.suppressed_at IS NOT NULL)) OR EXISTS(SELECT 1 FROM gyvft_campaign_recipients old WHERE old.recipient=r.recipient AND (old.bounced_at IS NOT NULL OR old.complained_at IS NOT NULL OR old.suppressed_at IS NOT NULL)))`;
    const people =
      await tx`SELECT * FROM gyvft_campaign_recipients r WHERE campaign_id=${c.id}::uuid AND batch_id IS NULL AND suppressed_at IS NULL AND skipped_at IS NULL AND (credited_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM gyvft_reward_wallets w WHERE w.account_id=r.account_id AND w.email=r.recipient)) ORDER BY id LIMIT 100 FOR UPDATE`;
    if (!people.length) return;
    const from = `${process.env.RESEND_FROM_NAME?.trim() || "GYVFT by Aarla"} <${process.env.RESEND_FROM_EMAIL?.trim() || "aarla@aarla.in"}>`;
    const payload = people.map((r) => {
      const email = campaignEmail(
        {
          subject: String(c.subject),
          message: String(c.message),
          points: Number(c.points),
        },
        origin(),
        new Date(r.expires_at).toISOString(),
        trackedEmailLinks(String(r.id), "/account/rewards", origin()),
      );
      return {
        from,
        to: [String(r.recipient)],
        ...email,
        tags: [{ name: "gyvft_campaign", value: String(r.id) }],
      };
    });
    const id = randomUUID(),
      ids = people.map((r) => String(r.id));
    await tx`INSERT INTO gyvft_campaign_mail_batches(id,campaign_id,payload,recipient_ids) VALUES(${id}::uuid,${c.id}::uuid,${tx.json(payload)},${ids}::uuid[])`;
    await tx`UPDATE gyvft_campaign_recipients SET batch_id=${id}::uuid WHERE id=ANY(${ids}::uuid[])`;
  });
}
/** Bounded, restartable daily job. No external requests hold a transaction. */
export async function processCampaigns() {
  const sql = getSql(),
    started = Date.now();
  if (!(await campaignStorageReady(sql)))
    return { installed: false, credited: 0, batches: 0 };
  // Signed callbacks can prove acceptance even when the original HTTP response was lost.
  // Reconcile that proof without issuing another provider request, including after 23 hours.
  await sql`UPDATE gyvft_campaign_mail_batches b SET state='accepted',error_code=NULL WHERE b.state<>'accepted' AND cardinality(b.recipient_ids)=(SELECT count(*) FROM gyvft_campaign_recipients r WHERE r.batch_id=b.id AND r.provider_id IS NOT NULL)`;
  await freezeAudience();
  let credited = 0,
    batches = 0;
  const accounts =
    await sql`SELECT DISTINCT r.account_id FROM gyvft_campaign_recipients r JOIN gyvft_reward_wallets w ON w.account_id=r.account_id JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE r.credited_at IS NULL AND r.skipped_at IS NULL AND r.expires_at>now() AND a.is_active AND r.recipient=a.email AND w.email=a.email LIMIT 200`;
  for (const a of accounts) {
    if (Date.now() - started > 25000) break;
    credited += await withTransaction((tx) =>
      claimCampaignPoints(tx, String(a.account_id)),
    );
  }
  if (process.env.RESEND_API_KEY?.trim())
    for (let i = 0; i < 5 && Date.now() - started < 40000; i++) {
      await prepareBatch();
      const [batch] =
        await sql`UPDATE gyvft_campaign_mail_batches SET state='sending',attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,now()),attempted_at=now() WHERE id=(SELECT id FROM gyvft_campaign_mail_batches WHERE (state='pending' OR (state IN ('sending','failed') AND attempted_at<now()-interval '5 minutes')) AND attempts<8 AND (first_attempt_at IS NULL OR first_attempt_at>now()-interval '23 hours') ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`;
      if (!batch) break;
      const [changed] =
        await sql`SELECT EXISTS(SELECT 1 FROM gyvft_campaign_recipients r JOIN gyvft_customer_accounts a ON a.id=r.account_id WHERE r.batch_id=${batch.id}::uuid AND (NOT a.is_active OR a.email<>r.recipient)) AS changed`;
      if (changed.changed) {
        await sql`UPDATE gyvft_campaign_mail_batches SET state='held',error_code='AUDIENCE_CHANGED' WHERE id=${batch.id}::uuid AND attempts=${batch.attempts}`;
        continue;
      }
      try {
        const ids = await sendCampaignBatch(String(batch.id), batch.payload);
        await withTransaction(async (tx) => {
          for (let j = 0; j < ids.length; j++)
            await tx`UPDATE gyvft_campaign_recipients SET provider_id=COALESCE(provider_id,${ids[j]}),accepted_at=COALESCE(accepted_at,now()) WHERE id=${batch.recipient_ids[j]}::uuid`;
          await tx`UPDATE gyvft_campaign_mail_batches SET state='accepted',error_code=NULL WHERE id=${batch.id}::uuid AND attempts=${batch.attempts}`;
        });
        batches++;
      } catch (e) {
        const code =
          e instanceof Error && /^CAMPAIGN_EMAIL_[A-Z0-9_]+$/.test(e.message)
            ? e.message
            : "CAMPAIGN_EMAIL_UNCERTAIN";
        await sql`UPDATE gyvft_campaign_mail_batches SET state='failed',error_code=${code} WHERE id=${batch.id}::uuid AND attempts=${batch.attempts}`;
      }
      if (i < 4) await new Promise((r) => setTimeout(r, 1100));
    }
  await sql`UPDATE gyvft_campaign_mail_batches SET state='held',error_code=COALESCE(error_code,'RETRY_WINDOW_ENDED') WHERE state IN ('sending','failed') AND (attempts>=8 OR first_attempt_at<=now()-interval '23 hours')`;
  await sql`UPDATE gyvft_customer_campaigns c SET state='completed',completed_at=now() WHERE c.state='running' AND NOT EXISTS(SELECT 1 FROM gyvft_campaign_recipients r WHERE r.campaign_id=c.id AND r.batch_id IS NULL AND r.suppressed_at IS NULL AND r.skipped_at IS NULL) AND NOT EXISTS(SELECT 1 FROM gyvft_campaign_mail_batches b WHERE b.campaign_id=c.id AND b.state<>'accepted')`;
  return { installed: true, credited, batches };
}

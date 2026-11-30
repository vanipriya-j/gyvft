import "server-only";
import { randomUUID } from "node:crypto";
import { trackedEmailLinks } from "./email-tracking";
import { after } from "next/server";
import type { Sql } from "postgres";
import { getSql } from "@/lib/database/client";
import { logger } from "@/lib/logging/logger";
import { isDemoAccount } from "./demo-accounts";
import { customerWelcomeEmail, welcomeKinds } from "./welcome-email";
import {
  NotificationTransportError,
  sendNotificationEmail,
} from "@/services/notifications/transports";

export async function onboardingReady(sql: Sql) {
  const [r] =
    await sql`SELECT to_regclass('gyvft_customer_onboarding') IS NOT NULL AND to_regclass('gyvft_customer_mail') IS NOT NULL AS ready`;
  return !!r?.ready;
}
const origin = () =>
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  (process.env.NODE_ENV === "production"
    ? "https://www.gyvft.com"
    : "http://localhost:3000");

/** Must use the caller's transaction. Registration and first invitation use enqueue exactly once. */
export async function queueCustomerWelcome(
  tx: Sql,
  accountId: string,
  source: "signup" | "invitation",
  tokenHash?: string,
) {
  if (isDemoAccount(accountId) || !(await onboardingReady(tx))) return;
  if (source === "invitation") {
    const [intake] =
      await tx`SELECT to_regclass('gyvft_customer_setup_emails') IS NOT NULL AS ready`;
    if (!intake.ready) return;
    const [proof] =
      await tx`SELECT id FROM gyvft_operations_intakes WHERE account_id=${accountId}::uuid AND created_account AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets WHERE account_id=${accountId}::uuid AND used_at IS NOT NULL AND token_hash<>${tokenHash || ""}) LIMIT 1`;
    if (!proof) return; // An ordinary password reset is not a new account activation.
  }
  const [a] =
    await tx`SELECT id,email,is_active FROM gyvft_customer_accounts WHERE id=${accountId}::uuid`;
  if (!a?.is_active) return;
  const inserted =
    await tx`INSERT INTO gyvft_customer_onboarding(account_id,source) VALUES(${accountId}::uuid,${source}) ON CONFLICT DO NOTHING RETURNING account_id`;
  if (!inserted.length) return;
  for (const kind of welcomeKinds) {
    const id = randomUUID(),
      base = origin();
    const tracking = trackedEmailLinks(
      id,
      kind === "aarla-welcome" ? "/account/rewards" : "/account",
      base,
    );
    const email = customerWelcomeEmail(kind, base, tracking);
    await tx`INSERT INTO gyvft_customer_mail(id,account_id,recipient,kind,subject,body_text,body_html) VALUES(${id}::uuid,${accountId}::uuid,${a.email},${kind},${email.subject},${email.text},${email.html}) ON CONFLICT DO NOTHING`;
  }
}
export async function recordOnboardingLogin(accountId: string) {
  try {
    const sql = getSql();
    if (await onboardingReady(sql))
      await sql`UPDATE gyvft_customer_onboarding SET first_login_at=COALESCE(first_login_at,now()) WHERE account_id=${accountId}::uuid`;
  } catch {
    logger.warn("Onboarding sign-in tracking pending", {
      code: "ONBOARDING_LOGIN_PENDING",
    });
  }
}
export async function recordOnboardingAction(
  accountId: string,
  action: "gift-enquiry" | "aarla-shop" | "rewards-connected",
) {
  try {
    const sql = getSql();
    if (await onboardingReady(sql))
      await sql`UPDATE gyvft_customer_onboarding SET first_action_at=now(),first_action=${action} WHERE account_id=${accountId}::uuid AND first_action_at IS NULL AND first_login_at IS NOT NULL`;
  } catch {
    logger.warn("Onboarding action tracking pending", {
      code: "ONBOARDING_ACTION_PENDING",
    });
  }
}
/** Provider requests never hold a database transaction/connection reservation. */
export async function deliverWelcomeEmails(accountId?: string) {
  const sql = getSql();
  if (!process.env.RESEND_API_KEY?.trim() || !(await onboardingReady(sql)))
    return { candidates: 0, accepted: 0 };
  const jobs =
    await sql`UPDATE gyvft_customer_mail SET state='sending',attempts=attempts+1,attempted_at=now(),first_attempt_at=COALESCE(first_attempt_at,now())
    WHERE id IN (SELECT m.id FROM gyvft_customer_mail m JOIN gyvft_customer_accounts a ON a.id=m.account_id
    WHERE m.kind<>'invitation' AND (${accountId || null}::uuid IS NULL OR m.account_id=${accountId || null}::uuid)
    AND a.is_active AND a.email=m.recipient
    AND (m.state='pending' OR (m.state='failed' AND m.attempted_at<now()-interval '2 minutes') OR (m.state='sending' AND m.attempted_at<now()-interval '5 minutes'))
    AND m.attempts<8 AND (m.first_attempt_at IS NULL OR m.first_attempt_at>now()-interval '23 hours')
    AND NOT EXISTS(SELECT 1 FROM gyvft_customer_mail b WHERE b.recipient=m.recipient AND (b.bounced_at IS NOT NULL OR b.complained_at IS NOT NULL OR b.suppressed_at IS NOT NULL))
    ORDER BY m.created_at,m.kind LIMIT 2 FOR UPDATE OF m SKIP LOCKED) RETURNING *`;
  let accepted = 0;
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    if (i) await new Promise((r) => setTimeout(r, 1100));
    try {
      const input = {
        id: String(job.id),
        to: String(job.recipient),
        subject: String(job.subject),
        text: String(job.body_text),
        html: String(job.body_html),
        tags: [{ name: "gyvft_mail", value: String(job.id) }],
      };
      let providerId: string;
      try {
        providerId = await sendNotificationEmail(input);
      } catch (error) {
        if (error instanceof NotificationTransportError && !error.retryable)
          throw error;
        await new Promise((r) => setTimeout(r, 1200));
        providerId = await sendNotificationEmail(input);
      }
      await sql`UPDATE gyvft_customer_mail SET state='accepted',accepted_at=COALESCE(accepted_at,now()),provider_id=${providerId} WHERE id=${job.id}::uuid AND attempts=${job.attempts} AND state='sending'`;
      accepted++;
    } catch {
      await sql`UPDATE gyvft_customer_mail SET state='failed' WHERE id=${job.id}::uuid AND attempts=${job.attempts} AND state='sending'`;
      logger.warn("Welcome email needs recovery", {
        code: "WELCOME_MAIL_PENDING",
        notificationId: job.id,
      });
    }
  }
  return { candidates: jobs.length, accepted };
}
export function scheduleWelcomeEmails(accountId: string) {
  try {
    after(async () => {
      try {
        await deliverWelcomeEmails(accountId);
      } catch {
        logger.warn("Welcome queue recovery needed", {
          code: "WELCOME_RECOVERY_PENDING",
        });
      }
    });
  } catch {
    /* Outside a response lifecycle, the durable queue is recovered explicitly or by cron. */
  }
}
/** Track invites alongside their existing outbox; never store the password token or invitation URL here. */
export async function trackInvitation(
  tx: Sql,
  input: { id: string; accountId: string; recipient: string; subject: string },
) {
  if (!(await onboardingReady(tx))) return;
  await tx`INSERT INTO gyvft_customer_mail(id,account_id,recipient,kind,subject) VALUES(${input.id}::uuid,${input.accountId}::uuid,${input.recipient},'invitation',${input.subject}) ON CONFLICT DO NOTHING`;
}
export async function invitationAccepted(id: string, providerId: string) {
  const sql = getSql();
  if (await onboardingReady(sql))
    await sql`UPDATE gyvft_customer_mail SET state='accepted',accepted_at=COALESCE(accepted_at,now()),provider_id=${providerId} WHERE id=${id}::uuid AND kind='invitation'`;
}
export async function invitationFailed(id: string) {
  const sql = getSql();
  if (await onboardingReady(sql))
    await sql`UPDATE gyvft_customer_mail SET state='failed' WHERE id=${id}::uuid AND kind='invitation' AND accepted_at IS NULL`;
}

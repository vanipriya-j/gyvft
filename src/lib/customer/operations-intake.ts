import "server-only";
import {
  guardAutomaticInvitation,
  rolloutInvitationsReady,
  AutomaticInvitationSkipped,
} from "./rollout-invitation-guard";
import { mergedAccountFilter } from "./account-merge-records";
import {
  trackInvitation,
  invitationAccepted,
  invitationFailed,
} from "./onboarding";
import { escapeHtml } from "@/lib/security/sanitize";
import { trackedEmailLinks } from "./email-tracking";
import { onboardingReady } from "./onboarding";
import { demoProjectContext } from "./demo-feature-context";
import { sampleRequirementPdf } from "./demo-feature-data";
import { demoKey } from "./demo-fixtures";
import {
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { Sql } from "postgres";
import { getSql } from "@/lib/database/client";
import {
  hashCustomerPassword,
  hashOpaqueToken,
  newOpaqueToken,
} from "./password";
import { validImage } from "./images";
import { demoAccountIds } from "./demo-accounts";
import { sendNotificationEmail } from "@/services/notifications/transports";
import { setupEmailFailure } from "./setup-email-failure";
import { setupInvitationEmail } from "./email-layout";
import {
  openOperationsValue,
  sealOperationsValue,
} from "@/lib/security/operations-values";
import { logger } from "@/lib/logging/logger";
import {
  operationsIntakeSchema,
  MAX_REQUIREMENT_TOTAL_BYTES,
  MAX_REQUIREMENT_FILE_BYTES,
  type RequirementAttachment,
  type IntakeCustomerSummary,
  type IntakeResult,
} from "./operations-intake-model";

export class OperationsIntakeError extends Error {}
export async function operationsIntakeReady(sql: Sql = getSql()) {
  const [row] =
    await sql`SELECT to_regclass('gyvft_operations_intakes')::text AS name`;
  return !!row?.name;
}
async function requireReady(sql: Sql) {
  if (!(await operationsIntakeReady(sql)))
    throw new OperationsIntakeError(
      "Customer intake needs its reviewed database update. Open /setup/operations-intake.",
    );
}
export async function requirementAttachmentsFor(
  projectId: string,
  sql: Sql = getSql(),
): Promise<RequirementAttachment[]> {
  const sample = await demoProjectContext(sql, projectId);
  if (sample) {
    const bytes = sampleRequirementPdf(
      String(sample.project.title),
      String(sample.project.brief),
    );
    return [
      {
        id: demoKey(`${projectId}:demo-requirement`),
        filename: "Sample requirement.pdf",
        mime_type: "application/pdf",
        size: bytes.length,
      },
    ];
  }
  if (!(await operationsIntakeReady(sql))) return [];
  return sql<
    RequirementAttachment[]
  >`SELECT id,filename,mime_type,octet_length(file_data)::int AS size FROM gyvft_requirement_attachments WHERE project_id=${projectId}::uuid ORDER BY position`;
}
export async function intakeAccessFor(
  accountIds: string[],
  sql: Sql = getSql(),
) {
  if (!accountIds.length || !(await operationsIntakeReady(sql))) return [];
  return sql<
    {
      account_id: string;
      setup_pending: boolean;
      setup_email_state: string | null;
      setup_email_sent_at: string | null;
      setup_email_request_id: string | null;
    }[]
  >`SELECT i.account_id,
    NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets r WHERE r.account_id=i.account_id AND r.used_at IS NOT NULL) AS setup_pending,
    (SELECT state FROM gyvft_customer_setup_emails e WHERE e.account_id=i.account_id ORDER BY created_at DESC,id DESC LIMIT 1) AS setup_email_state,
    (SELECT sent_at FROM gyvft_customer_setup_emails e WHERE e.account_id=i.account_id ORDER BY created_at DESC,id DESC LIMIT 1) AS setup_email_sent_at,
    (SELECT id FROM gyvft_customer_setup_emails e WHERE e.account_id=i.account_id ORDER BY created_at DESC,id DESC LIMIT 1) AS setup_email_request_id
    FROM gyvft_operations_intakes i WHERE i.created_account AND i.account_id=ANY(${accountIds}::uuid[])`;
}
export async function intakeCustomers(
  query: string,
  sql: Sql = getSql(),
): Promise<IntakeCustomerSummary[]> {
  await requireReady(sql);
  const search = "%" + query.trim().slice(0, 120) + "%";
  const mergedFilter = await mergedAccountFilter(sql);
  return sql<
    IntakeCustomerSummary[]
  >`SELECT a.id,a.email,COALESCE(f.name,'') AS name,a.is_active,
    EXISTS(SELECT 1 FROM gyvft_operations_intakes i WHERE i.account_id=a.id AND i.created_account) AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets r WHERE r.account_id=a.id AND r.used_at IS NOT NULL) AS setup_pending,
    (SELECT state FROM gyvft_customer_setup_emails e WHERE e.account_id=a.id ORDER BY created_at DESC LIMIT 1) AS setup_email_state
    FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles f ON f.account_id=a.id
    WHERE (a.email ILIKE ${search} OR f.name ILIKE ${search}) AND NOT(a.id=ANY(${demoAccountIds}::uuid[])) ${sql.unsafe(mergedFilter)}
    ORDER BY a.created_at DESC LIMIT 30`;
}
function decodeFile(file: { data: string; mime: string; filename: string }) {
  const bytes = Buffer.from(file.data, "base64");
  if (
    bytes.toString("base64") !== file.data ||
    bytes.length > MAX_REQUIREMENT_FILE_BYTES
  )
    throw new OperationsIntakeError("Use files under 2 MB each.");
  const valid =
    file.mime === "application/pdf"
      ? bytes.length >= 12 && bytes.subarray(0, 5).toString() === "%PDF-"
      : validImage(bytes, file.mime);
  if (!valid)
    throw new OperationsIntakeError("Use valid PDF, PNG, JPEG or WebP files.");
  return { ...file, bytes };
}
export async function createOperationsIntake(
  raw: unknown,
): Promise<IntakeResult> {
  const input = operationsIntakeSchema.parse(raw),
    sql = getSql();
  await requireReady(sql);
  const files = input.files.map(decodeFile);
  if (
    files.reduce((total, file) => total + file.bytes.length, 0) >
    MAX_REQUIREMENT_TOTAL_BYTES
  )
    throw new OperationsIntakeError(
      "Keep all attached files together under 2.5 MB. Images are optimised before uploading.",
    );
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  // The randomly generated initial password is never returned, logged or sent.
  const passwordHash =
    input.customer.kind === "new"
      ? await hashCustomerPassword(newOpaqueToken())
      : null;
  return sql.begin(async (rawTx) => {
    const tx = rawTx as unknown as Sql;
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${"ops-intake:" + input.request_id},0))`;
    const [prior] =
      await tx`SELECT i.*,a.email,COALESCE(f.name,'') AS name FROM gyvft_operations_intakes i JOIN gyvft_customer_accounts a ON a.id=i.account_id LEFT JOIN gyvft_customer_profiles f ON f.account_id=a.id WHERE i.id=${input.request_id}::uuid`;
    if (prior) {
      if (prior.input_hash !== digest)
        throw new OperationsIntakeError(
          "This save key belongs to different data. Start a new save.",
        );
      const [reset] =
        await tx`SELECT 1 FROM gyvft_customer_password_resets WHERE account_id=${prior.account_id}::uuid AND used_at IS NOT NULL LIMIT 1`;
      return {
        account_id: prior.account_id,
        email: prior.email,
        name: prior.name,
        created_account: prior.created_account,
        project_id: prior.project_id,
        setup_pending: prior.created_account && !reset,
        duplicate: true,
      };
    }
    let account: { id: string; email: string; is_active: boolean } | undefined;
    if (input.customer.kind === "new") {
      [account] = await tx<
        { id: string; email: string; is_active: boolean }[]
      >`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES(${input.customer.email},${passwordHash!}) ON CONFLICT(email) DO NOTHING RETURNING id,email,is_active`;
      if (!account)
        throw new OperationsIntakeError(
          "A customer already exists with this email. Choose Existing customer to use their account.",
        );
      await tx`INSERT INTO gyvft_customer_profiles(account_id,name,about,interests,avoid,share_profile) VALUES(${account.id}::uuid,${input.customer.name},'','','',false)`;
    } else {
      [account] = await tx<
        { id: string; email: string; is_active: boolean }[]
      >`SELECT id,email,is_active FROM gyvft_customer_accounts WHERE id=${input.customer.id}::uuid AND email=${input.customer.email} FOR UPDATE`;
      if (!account?.is_active || demoAccountIds.includes(account.id))
        throw new OperationsIntakeError(
          "Choose an active customer account. Sample accounts cannot receive real requirements.",
        );
    }
    const [profile] =
      await tx`SELECT name FROM gyvft_customer_profiles WHERE account_id=${account.id}::uuid`;
    let projectId: string | null = null;
    if (input.requirement) {
      projectId = randomUUID();
      const r = input.requirement;
      const story =
        r.story || "The requirement was supplied in the attached files.";
      const document = {
        title: r.title,
        story,
        occasion: r.occasion,
        recipients: r.recipients,
        budget: r.budget,
        budget_basis: r.budget_basis,
        city: r.city,
        phone: r.phone,
        delivery_date: r.delivery_date || "",
        source: "operations",
        version: 1,
      };
      await tx`INSERT INTO customer_projects(id,submission_key,customer_account_id,customer_email,title,brief,customer_type,organisation_name,is_draft,draft_document,occasion_date,delivery_date,next_action) VALUES(${projectId}::uuid,${"gyvft-ops-intake:" + input.request_id},${account.id}::uuid,${account.email},${r.title},${story},${r.customer_type},${r.organisation_name || null},false,${tx.json(document)},${r.occasion_date}::date,${r.delivery_date}::date,'Your requirement is with Aarla. We will curate options for you.')`;
      await tx`INSERT INTO gyvft_gift_brief_revisions(project_id,version,document) VALUES(${projectId}::uuid,1,${tx.json(document)})`;
      for (const [index, file] of files.entries())
        await tx`INSERT INTO gyvft_requirement_attachments(project_id,filename,mime_type,file_data,position) VALUES(${projectId}::uuid,${file.filename},${file.mime},${file.bytes},${index + 1})`;
      await tx`INSERT INTO customer_project_events(project_id,title,body) VALUES(${projectId}::uuid,'Requirement recorded by GYVFT','The GYVFT team added this requirement on your behalf.')`;
    }
    await tx`INSERT INTO gyvft_operations_intakes(id,account_id,project_id,created_account,input_hash) VALUES(${input.request_id}::uuid,${account.id}::uuid,${projectId}::uuid,${input.customer.kind === "new"},${digest})`;
    const [setup] =
      await tx`SELECT EXISTS(SELECT 1 FROM gyvft_operations_intakes WHERE account_id=${account.id}::uuid AND created_account) AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets WHERE account_id=${account.id}::uuid AND used_at IS NOT NULL) AS pending`;
    return {
      account_id: account.id,
      email: account.email,
      name: profile?.name || "",
      created_account: input.customer.kind === "new",
      project_id: projectId,
      setup_pending: !!setup?.pending,
      duplicate: false,
    };
  });
}
function emailKey() {
  const secret = process.env.SETUP_SECRET?.trim();
  if (!secret || secret.length < 11)
    throw new OperationsIntakeError("Operations access is not configured.");
  return createHmac("sha256", secret)
    .update("gyvft:customer-setup-email:v1")
    .digest();
}
function sealToken(token: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", emailKey(), iv);
  return Buffer.concat([
    iv,
    cipher.update(token, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
function openToken(value: string) {
  const bytes = Buffer.from(value, "base64"),
    decipher = createDecipheriv(
      "aes-256-gcm",
      emailKey(),
      bytes.subarray(0, 12),
    );
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([
    decipher.update(bytes.subarray(12, -16)),
    decipher.final(),
  ]).toString("utf8");
}
type SetupMail = {
  id: string;
  account_id: string;
  recipient: string;
  token_ciphertext: string;
  expires_at: Date | string;
  created_at: Date | string;
  state: string;
  attempted_at: Date | string | null;
};
export async function sendOperationsSetupEmail(
  accountId: string,
  requestId: string,
  automatic?: { recipient: string },
) {
  const sql = getSql();
  await requireReady(sql);
  const mail = await sql.begin(async (rawTx) => {
    const tx = rawTx as unknown as Sql;
    if (automatic)
      await guardAutomaticInvitation(
        tx,
        accountId,
        requestId,
        automatic.recipient,
      );
    const [account] =
      await tx`SELECT id,email,is_active FROM gyvft_customer_accounts WHERE id=${accountId}::uuid FOR UPDATE`;
    if (automatic && account?.email !== automatic.recipient)
      throw new AutomaticInvitationSkipped(
        "The customer's email changed before sending.",
      );
    if (automatic) {
      const [p] =
        await tx`SELECT EXISTS(SELECT 1 FROM gyvft_operations_intakes WHERE account_id=${accountId}::uuid AND created_account) AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets WHERE account_id=${accountId}::uuid AND used_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM gyvft_customer_onboarding WHERE account_id=${accountId}::uuid) AS pending`;
      if (!account?.is_active || !p.pending)
        throw new AutomaticInvitationSkipped(
          "The customer has already set up the account or it is inactive.",
        );
    }
    if (!automatic && (await rolloutInvitationsReady(tx))) {
      const [active] =
        await tx`SELECT invite_id FROM gyvft_customer_rollout r WHERE r.account_id=${accountId}::uuid AND r.invite_state='sending' AND r.invite_lease_until>now() AND r.invite_id<>${requestId}::uuid AND EXISTS(SELECT 1 FROM gyvft_customer_setup_emails e WHERE e.id=r.invite_id)`;
      if (active)
        throw new OperationsIntakeError(
          "An automatic invitation is being sent. Refresh before starting another email.",
        );
    }
    if (!account?.is_active || demoAccountIds.includes(accountId))
      throw new OperationsIntakeError("Choose an active customer account.");
    const [prior] = await tx<
      SetupMail[]
    >`SELECT * FROM gyvft_customer_setup_emails WHERE id=${requestId}::uuid`;
    if (prior) {
      if (prior.account_id !== accountId)
        throw new OperationsIntakeError(
          "This email action belongs to another customer.",
        );
      if (prior.state !== "sent") {
        const [reset] =
          await tx`SELECT used_at FROM gyvft_customer_password_resets WHERE token_hash=(SELECT token_hash FROM gyvft_customer_setup_emails WHERE id=${prior.id}::uuid)`;
        if (!reset || reset.used_at)
          throw new OperationsIntakeError(
            "This customer already has account access. They can sign in or use Forgot password.",
          );
      }
      await trackInvitation(tx, {
        id: prior.id,
        accountId,
        recipient: prior.recipient,
        subject: "Your GYVFT account is ready to set up",
      });
      return prior;
    }
    const [pending] =
      await tx`SELECT EXISTS(SELECT 1 FROM gyvft_operations_intakes WHERE account_id=${accountId}::uuid AND created_account) AND NOT EXISTS(SELECT 1 FROM gyvft_customer_password_resets WHERE account_id=${accountId}::uuid AND used_at IS NOT NULL) AS pending`;
    if (!pending?.pending)
      throw new OperationsIntakeError(
        "This customer already has account access. They can sign in or use Forgot password.",
      );
    const token = newOpaqueToken(),
      hash = hashOpaqueToken(token),
      expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      encrypted = sealToken(token);
    await tx`INSERT INTO gyvft_customer_password_resets(token_hash,account_id,expires_at) VALUES(${hash},${accountId}::uuid,${expires})`;
    const [row] = await tx<
      SetupMail[]
    >`INSERT INTO gyvft_customer_setup_emails(id,account_id,token_hash,token_ciphertext,recipient,expires_at) VALUES(${requestId}::uuid,${accountId}::uuid,${hash},${encrypted},${account.email},${expires}) RETURNING *`;
    await trackInvitation(tx, {
      id: row.id,
      accountId,
      recipient: row.recipient,
      subject: "Your GYVFT account is ready to set up",
    });
    return row;
  });
  if (mail.state === "sent")
    return {
      state: "sent",
      message:
        "The setup email was already accepted by the email provider. It was not sent twice.",
    };
  if (new Date(mail.expires_at).getTime() <= Date.now())
    throw new OperationsIntakeError(
      "This setup link expired. Start a new setup email.",
    );
  const claimed = await sql.begin(async (rawTx) => {
    const tx = rawTx as unknown as Sql;
    const [account] =
      await tx`SELECT is_active,email FROM gyvft_customer_accounts WHERE id=${accountId}::uuid FOR KEY SHARE`;
    if (account?.email !== mail.recipient)
      throw new OperationsIntakeError(
        "The customer's email changed. This saved invitation will not be sent to the previous address.",
      );
    if (!account?.is_active)
      throw new OperationsIntakeError(
        "This account was merged or disabled. Refresh the customer list.",
      );
    const [row] =
      await tx`UPDATE gyvft_customer_setup_emails SET state='sending',attempted_at=now() WHERE id=${mail.id}::uuid AND (state IN ('pending','failed') OR (state='sending' AND attempted_at<now()-interval '5 minutes')) RETURNING id`;
    return row || null;
  });
  if (!claimed)
    return {
      state: "sending",
      message: "The setup email is being sent. Refresh before retrying.",
    };
  try {
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      (process.env.NODE_ENV === "production"
        ? "https://www.gyvft.com"
        : "http://localhost:3000");
    const url = new URL("/account/login", origin);
    url.searchParams.set("reset", openToken(mail.token_ciphertext));
    url.searchParams.set("setup", "1");
    const expiry = new Date(mail.expires_at).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
    const trackingReady = await onboardingReady(sql);
    const tracking = trackingReady
      ? trackedEmailLinks(mail.id, url.href, origin)
      : null;
    const link = tracking?.click || url.href;
    const modern = {
      id: mail.id,
      to: mail.recipient,
      subject: "Your GYVFT account is ready to set up",
      tags: [{ name: "gyvft_mail", value: mail.id }],
      text: `Welcome to GYVFT by Aarla. Your account is ready for your people, occasions, gifts and Aarla benefits. Choose your own password using this secure link. It can be used once and expires on ${expiry}.\n\n${link}\n\nUse the email address this invitation was sent to. Your password is private to you. If you were not expecting this invitation, you can ignore it.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;background:#fffdf8;color:#24251f"><h1 style="font-family:Georgia,serif;font-weight:normal">Welcome to GYVFT by Aarla.</h1><p>Your account is ready for your people, occasions, gifts and Aarla benefits.</p><p><a style="display:inline-block;background:#b91f2a;color:white;padding:14px 20px;border-radius:6px" href="${escapeHtml(link)}">Set up my GYVFT account</a></p><p>This single-use link expires on ${escapeHtml(expiry)}. Choose your own password and use this email address to sign in.</p><p>If you were not expecting this invitation, you can ignore it.</p><p style="font-size:12px"><a href="${escapeHtml(new URL("/privacy", origin).href)}">Privacy</a></p></div>`,
    };
    // Preserve the provider request body when retrying a pre-release one-hour invitation.
    if (tracking)
      modern.html = modern.html.replace(
        "</div>",
        `<img src="${escapeHtml(tracking.open)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px"/></div>`,
      );
    const legacy =
      new Date(mail.expires_at).getTime() -
        new Date(mail.created_at).getTime() <=
      3601000;
    let providerInput: Parameters<typeof sendNotificationEmail>[0] = legacy
      ? {
          id: mail.id,
          to: mail.recipient,
          subject: modern.subject,
          text: `The GYVFT team has prepared your account so you can follow your gifting requests. Choose your own password using this secure link. It expires in one hour.\n\n${url.href}\n\nYour password is private to you. If you were not expecting this invitation, you can ignore it.`,
        }
      : modern;
    if (trackingReady) {
      const [saved] =
        await sql`SELECT body_text,body_html,subject FROM gyvft_customer_mail WHERE id=${mail.id}::uuid AND account_id=${accountId}::uuid AND kind='invitation'`;
      if (!saved)
        throw new OperationsIntakeError(
          "The invitation record needs review before sending.",
        );
      const prefix = "gyvft-invitation-body:v1:";
      if (
        typeof saved?.body_text === "string" &&
        saved.body_text.startsWith(prefix)
      ) {
        const snapshot = JSON.parse(
          openOperationsValue(
            saved.body_text.slice(prefix.length),
            "gyvft:invitation-body:v1",
          ),
        );
        if (
          typeof snapshot.subject !== "string" ||
          typeof snapshot.text !== "string" ||
          (snapshot.html !== undefined && typeof snapshot.html !== "string")
        )
          throw new OperationsIntakeError(
            "The saved invitation needs review before it can be retried.",
          );
        providerInput = {
          ...providerInput,
          subject: snapshot.subject,
          text: snapshot.text,
          html: snapshot.html,
        };
      } else if (saved?.body_text) {
        // Preserve any existing unversioned invitation body from an older deployment.
        providerInput = {
          ...providerInput,
          subject: String(saved.subject),
          text: String(saved.body_text),
          html: saved.body_html ? String(saved.body_html) : undefined,
        };
      } else {
        // Earlier attempts keep their previous layout so the provider's retry key stays valid.
        if (!legacy && !mail.attempted_at)
          providerInput = {
            ...modern,
            ...setupInvitationEmail(link, expiry, origin, tracking?.open),
          };
        const sealed = sealOperationsValue(
          JSON.stringify({
            subject: providerInput.subject,
            text: providerInput.text,
            ...(providerInput.html ? { html: providerInput.html } : {}),
          }),
          "gyvft:invitation-body:v1",
        );
        await sql`UPDATE gyvft_customer_mail SET body_text=${prefix + sealed},body_html=NULL WHERE id=${mail.id}::uuid AND account_id=${accountId}::uuid AND kind='invitation' AND body_text IS NULL`;
      }
    }
    let providerId: string;
    try {
      providerId = await sendNotificationEmail(providerInput);
    } catch (error) {
      // A bounded retry reuses the exact request body and provider idempotency key.
      if (
        !error ||
        typeof error !== "object" ||
        !("retryable" in error) ||
        error.retryable !== true
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      providerId = await sendNotificationEmail(providerInput);
    }
    await sql`UPDATE gyvft_customer_setup_emails SET state='sent',sent_at=now() WHERE id=${mail.id}::uuid`;
    // Sending succeeded even if secondary tracking cannot be updated.
    try {
      await invitationAccepted(mail.id, providerId);
    } catch {
      logger.warn("Invitation tracking pending", {
        code: "INVITATION_TRACKING_PENDING",
      });
    }
    return {
      state: "sent",
      message:
        "Setup email accepted by the email provider. Ask the customer to check their inbox; delivery is not yet confirmed.",
    };
  } catch (error) {
    const failure = setupEmailFailure(error);
    await sql`UPDATE gyvft_customer_setup_emails SET state='failed' WHERE id=${mail.id}::uuid`;
    try {
      await invitationFailed(mail.id);
    } catch {
      /* Existing invitation recovery remains authoritative. */
    }
    logger.warn("Operations customer setup email needs attention", {
      code: "CUSTOMER_SETUP_EMAIL_PENDING",
      requestId: mail.id,
      failureCode: failure.code,
    });
    return {
      state: "failed",
      message: failure.message,
      failure_code: failure.code,
      reference: mail.id,
    };
  }
}

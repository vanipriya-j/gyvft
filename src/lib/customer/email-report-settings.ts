import "server-only";
import { z } from "zod";
import type { Sql } from "postgres";
import { getSql } from "@/lib/database/client";
import {
  openOperationsValue,
  sealOperationsValue,
  operationsValueKey,
} from "@/lib/security/operations-values";
import { AppError } from "@/lib/errors/app-error";
import { runPendingMigrations } from "@/lib/database/migrations";
import { onboardingReady } from "./onboarding";
const purpose = "gyvft:email-report-settings:v1";
export const emailReportingEndpoint =
  "https://www.gyvft.com/api/webhooks/resend";
export const emailReportEvents = [
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.failed",
  "email.suppressed",
  "email.opened",
  "email.clicked",
] as const;
const privateConfig = z
  .object({
    managementKey: z.string().optional(),
    webhookId: z.string().optional(),
    signingSecret: z.string().optional(),
  })
  .strict();
type PrivateConfig = z.infer<typeof privateConfig>;
export const connectEmailReportsInput = z
  .object({
    request_id: z.string().uuid(),
    expected_version: z.number().int().min(0),
    api_key: z
      .string()
      .trim()
      .min(10)
      .max(512)
      .regex(/^re_[A-Za-z0-9_-]+$/)
      .optional(),
    approve_storage: z.boolean().default(false),
  })
  .strict();
async function storageReady(sql: Sql) {
  const [r] =
    await sql`SELECT to_regclass('gyvft_email_report_settings') IS NOT NULL AS ready`;
  return !!r?.ready;
}
async function setting(sql: Sql) {
  if (!(await storageReady(sql))) return null;
  const [r] =
    await sql`SELECT * FROM gyvft_email_report_settings WHERE singleton=true`;
  return r || null;
}
function decode(payload: unknown): PrivateConfig {
  return payload
    ? privateConfig.parse(
        JSON.parse(openOperationsValue(String(payload), purpose)),
      )
    : {};
}
export async function emailReportsConfigured(sql: Sql = getSql()) {
  if (process.env.RESEND_WEBHOOK_SECRET?.trim()) return true;
  const row = await setting(sql);
  return !!(row?.connected && row.payload);
}
export async function emailReportSigningSecret() {
  try {
    const r = await setting(getSql());
    const c = decode(r?.payload);
    if (c.signingSecret) return c.signingSecret;
  } catch {
    if (!process.env.RESEND_WEBHOOK_SECRET?.trim())
      throw new AppError(
        "INTEGRATION_ERROR",
        "Email delivery reports are temporarily unavailable.",
      );
  }
  return process.env.RESEND_WEBHOOK_SECRET?.trim() || null;
}
export async function emailReportSettingsStatus() {
  const sql = getSql();
  const row = await setting(sql);
  let readable = true,
    hasManagementKey = false;
  try {
    hasManagementKey = !!decode(row?.payload).managementKey;
  } catch {
    readable = false;
  }
  let lastEvent: string | null = null;
  const onboarding = await onboardingReady(sql);
  if (onboarding) {
    const [e] =
      await sql`SELECT max(GREATEST(delivered_at,bounced_at,complained_at,suppressed_at,failed_at)) AS last_event FROM gyvft_customer_mail`;
    lastEvent = e.last_event ? new Date(e.last_event).toISOString() : null;
  }
  return {
    storageInstalled: await storageReady(sql),
    onboardingInstalled: onboarding,
    version: Number(row?.version || 0),
    connected: !!row?.connected || !!process.env.RESEND_WEBHOOK_SECRET?.trim(),
    credentialAvailable:
      hasManagementKey || !!process.env.RESEND_API_KEY?.trim(),
    readable,
    checkedAt: row?.checked_at ? new Date(row.checked_at).toISOString() : null,
    lastEvent,
    openClickAvailable: !!process.env.SETUP_SECRET?.trim() && onboarding,
    busy:
      !!row?.lease_until && new Date(row.lease_until).getTime() > Date.now(),
  };
}
async function provider(
  key: string,
  path: string,
  method = "GET",
  body?: unknown,
  requestId?: string,
): Promise<unknown> {
  const response = await fetch("https://api.resend.com" + path, {
    method,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(requestId
        ? { "Idempotency-Key": "gyvft-email-reports-" + requestId }
        : {}),
    },
    signal: AbortSignal.timeout(5000),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status === 401 || response.status === 403)
    throw new AppError(
      "FORBIDDEN",
      "This email key cannot manage delivery reports. Add a Resend key with Full access in this panel; no Vercel change is needed.",
    );
  if (!response.ok)
    throw new AppError(
      "INTEGRATION_ERROR",
      response.status === 429
        ? "The email service is busy. Wait briefly and check again."
        : "The email service could not confirm the connection. Check again before retrying.",
    );
  return response.json();
}
const hookSchema = z.object({
  id: z.string().min(1).max(200),
  endpoint: z.string().url(),
  status: z.string(),
  events: z.array(z.string()),
  signing_secret: z.string().min(10).max(512).optional(),
});
async function findHook(key: string) {
  let after: string | undefined;
  for (let i = 0; i < 3; i++) {
    const r = z
      .object({ data: z.array(hookSchema), has_more: z.boolean().optional() })
      .parse(
        await provider(
          key,
          "/webhooks?limit=100" +
            (after ? "&after=" + encodeURIComponent(after) : ""),
        ),
      );
    const matches = r.data.filter((h) => h.endpoint === emailReportingEndpoint);
    if (matches.length > 1)
      throw new AppError(
        "CONFLICT",
        "More than one GYVFT delivery connection exists. Contact support before reconnecting.",
      );
    if (matches.length) return matches[0];
    if (!r.has_more) return null;
    const next = r.data.at(-1)?.id;
    if (!next || next === after) break;
    after = next;
    await new Promise((r) => setTimeout(r, 550));
  }
  throw new AppError(
    "CONFLICT",
    "The email account has too many connections to check safely in one request. Contact support.",
  );
}
export async function connectEmailReports(raw: unknown) {
  const input = connectEmailReportsInput.parse(raw),
    sql = getSql();
  operationsValueKey(purpose); // Validate encryption before any provider mutation.
  const needsStorage = !(await storageReady(sql)),
    needsOnboarding = !(await onboardingReady(sql));
  if (needsStorage || needsOnboarding) {
    if (!input.approve_storage)
      throw new AppError(
        "SETUP_REQUIRED",
        "Approve adding private email reporting storage in this panel first. Existing customer data is preserved.",
      );
    if (needsOnboarding)
      await runPendingMigrations(sql, undefined, "onboarding");
    if (needsStorage)
      await runPendingMigrations(sql, undefined, "email-reports");
  }
  await sql`INSERT INTO gyvft_email_report_settings(singleton) VALUES(true) ON CONFLICT DO NOTHING`;
  const prior = await setting(sql);
  let current: PrivateConfig;
  try {
    current = decode(prior?.payload);
  } catch {
    if (!input.api_key && !process.env.RESEND_API_KEY?.trim())
      throw new AppError(
        "SETUP_REQUIRED",
        "Add an email management key here to repair the saved connection.",
      );
    current = {};
  }
  const key =
    input.api_key ||
    current.managementKey ||
    process.env.RESEND_API_KEY?.trim();
  if (!key)
    throw new AppError(
      "SETUP_REQUIRED",
      "Add a Resend key with Full access in this panel to connect delivery reports.",
    );
  const lease =
    await sql`UPDATE gyvft_email_report_settings SET lease_id=${input.request_id}::uuid,lease_until=now()+interval '2 minutes' WHERE singleton=true AND version=${input.expected_version} AND (lease_until IS NULL OR lease_until<=now()) RETURNING singleton`;
  if (!lease.length)
    throw new AppError(
      "CONFLICT",
      "Email settings changed or another connection attempt is running. Check status before retrying.",
    );
  try {
    let hook = await findHook(key);
    // Persist a proven management credential before any uncertain create, so recovery can find the same hook.
    await sql`UPDATE gyvft_email_report_settings SET payload=${sealOperationsValue(JSON.stringify({ ...current, managementKey: key }), purpose)},updated_at=now() WHERE singleton=true AND lease_id=${input.request_id}::uuid`;
    await new Promise((r) => setTimeout(r, 550));
    if (!hook) {
      const created = z.object({ id: z.string().min(1).max(200) }).parse(
        await provider(
          key,
          "/webhooks",
          "POST",
          {
            endpoint: emailReportingEndpoint,
            events: [...emailReportEvents],
          },
          input.request_id,
        ),
      );
      await new Promise((r) => setTimeout(r, 550));
      hook = hookSchema.parse(
        await provider(key, "/webhooks/" + encodeURIComponent(created.id)),
      );
    } else {
      hook = hookSchema.parse(
        await provider(key, "/webhooks/" + encodeURIComponent(hook.id)),
      );
    }
    if (hook.endpoint !== emailReportingEndpoint)
      throw new AppError(
        "CONFLICT",
        "The email connection points somewhere else. No connection was saved.",
      );
    if (
      hook.status !== "enabled" ||
      emailReportEvents.some((e) => !hook!.events.includes(e))
    ) {
      await new Promise((r) => setTimeout(r, 550));
      await provider(key, "/webhooks/" + encodeURIComponent(hook.id), "PATCH", {
        status: "enabled",
        events: [...new Set([...hook.events, ...emailReportEvents])],
      });
      await new Promise((r) => setTimeout(r, 550));
      hook = hookSchema.parse(
        await provider(key, "/webhooks/" + encodeURIComponent(hook.id)),
      );
    }
    if (
      hook.endpoint !== emailReportingEndpoint ||
      hook.status !== "enabled" ||
      emailReportEvents.some((e) => !hook!.events.includes(e)) ||
      !hook.signing_secret
    )
      throw new AppError(
        "INTEGRATION_ERROR",
        "The email provider has not confirmed the reporting connection. Check status before retrying.",
      );
    const saved =
      await sql`UPDATE gyvft_email_report_settings SET payload=${sealOperationsValue(JSON.stringify({ managementKey: key, webhookId: hook.id, signingSecret: hook.signing_secret }), purpose)},connected=true,version=version+1,checked_at=now(),updated_at=now(),lease_id=NULL,lease_until=NULL WHERE singleton=true AND lease_id=${input.request_id}::uuid RETURNING version`;
    if (!saved.length)
      throw new AppError(
        "CONFLICT",
        "Connection ownership changed. Check status before retrying.",
      );
    return {
      message:
        "Email delivery reports are connected. Delivery and bounce reports will appear as emails are processed. No customer email was sent.",
      settings: await emailReportSettingsStatus(),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "INTEGRATION_ERROR",
      "The email service could not confirm this connection. Check its status before retrying.",
    );
  } finally {
    await sql`UPDATE gyvft_email_report_settings SET lease_id=NULL,lease_until=NULL WHERE singleton=true AND lease_id=${input.request_id}::uuid`;
  }
}
export async function checkEmailReports() {
  const row = await setting(getSql()),
    c = decode(row?.payload);
  if (!c.webhookId)
    return {
      message:
        "Connect email delivery reports first. Open and click estimates work for new GYVFT emails after onboarding is enabled.",
      settings: await emailReportSettingsStatus(),
    };
  const key = c.managementKey || process.env.RESEND_API_KEY?.trim();
  if (!key)
    throw new AppError("SETUP_REQUIRED", "Add a Resend key in this panel.");
  const h = hookSchema.parse(
    await provider(key, "/webhooks/" + encodeURIComponent(c.webhookId)),
  );
  const connected =
    h.endpoint === emailReportingEndpoint &&
    h.status === "enabled" &&
    emailReportEvents.every((e) => h.events.includes(e));
  await getSql()`UPDATE gyvft_email_report_settings SET connected=${connected},checked_at=now() WHERE singleton=true AND version=${row!.version} AND lease_id IS NULL`;
  return {
    message: connected
      ? "Email reporting connection checked. No customer email was sent."
      : "The delivery connection needs repair. Use Connect email reporting to restore it.",
    settings: await emailReportSettingsStatus(),
  };
}
export type EmailReportSettingsStatus = Awaited<
  ReturnType<typeof emailReportSettingsStatus>
>;

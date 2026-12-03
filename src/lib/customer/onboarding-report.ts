import { emailReportsConfigured } from "./email-report-settings";
import "server-only";
import { z } from "zod";
import { getSql } from "@/lib/database/client";
import type { Sql } from "postgres";
import { onboardingReady } from "./onboarding";
import { AppError } from "@/lib/errors/app-error";
import { onboardingFilters } from "./onboarding-filters";
export const onboardingReportInput = z
  .object({
    days: z.union([z.literal(30), z.literal(90), z.literal(0)]).default(30),
    query: z.string().trim().max(120).default(""),
    page: z.number().int().min(0).max(10000).default(0),
    filter: z.enum(onboardingFilters).default("all"),
  })
  .strict();
export async function onboardingReport(raw: unknown) {
  const input = onboardingReportInput.parse(raw);
  const since = new Date(
    input.days ? Date.now() - input.days * 86400000 : 0,
  ).toISOString();
  return getSql().begin(async (rawTx) => {
    const tx = rawTx as unknown as Sql;
    await tx`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
    if (!(await onboardingReady(tx)))
      return {
        installed: false as const,
        webhookConfigured: await emailReportsConfigured(tx),
        rows: [],
        hasMore: false,
        totals: null,
      };
    const rows =
      await tx`SELECT a.id,a.email,COALESCE(p.name,'') AS name,o.source,o.ready_at,o.first_login_at,o.first_action_at,o.first_action,
      m.messages,m.invited,m.delivered,m.opened,m.clicked,m.bounced,m.invited_at,
      EXISTS(SELECT 1 FROM gyvft_customer_setup_emails e WHERE e.account_id=a.id AND e.state='failed') AS invitation_failed
      FROM gyvft_customer_accounts a LEFT JOIN gyvft_customer_profiles p ON p.account_id=a.id
      LEFT JOIN gyvft_customer_onboarding o ON o.account_id=a.id
      LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',id,'kind',kind,'recipient',recipient,'state',state,'createdAt',created_at,'acceptedAt',accepted_at,'deliveredAt',delivered_at,'openedAt',opened_at,'clickedAt',clicked_at,'bouncedAt',bounced_at,'complainedAt',complained_at,'suppressedAt',suppressed_at,'failedAt',failed_at,'attempts',attempts) ORDER BY created_at DESC) AS messages,
        bool_or(kind='invitation' AND recipient=a.email AND accepted_at IS NOT NULL) AS invited,
        bool_or(kind='invitation' AND recipient=a.email AND delivered_at IS NOT NULL) AS delivered,bool_or(kind='invitation' AND recipient=a.email AND opened_at IS NOT NULL) AS opened,
        bool_or(kind='invitation' AND recipient=a.email AND clicked_at IS NOT NULL) AS clicked,
        bool_or(kind='invitation' AND recipient=a.email AND (bounced_at IS NOT NULL OR complained_at IS NOT NULL OR suppressed_at IS NOT NULL)) AS bounced,
        max(created_at) FILTER(WHERE kind='invitation' AND recipient=a.email) AS invited_at
        FROM gyvft_customer_mail WHERE account_id=a.id) m ON true
      WHERE a.is_active AND (o.ready_at>=${since}::timestamptz OR m.invited_at>=${since}::timestamptz OR EXISTS(SELECT 1 FROM gyvft_operations_intakes i WHERE i.account_id=a.id AND i.created_account AND i.created_at>=${since}::timestamptz))
      ORDER BY COALESCE(m.invited_at,o.ready_at,a.created_at) DESC,a.id LIMIT 10001`;
    if (rows.length > 10000)
      throw new AppError(
        "CONFLICT",
        "Choose a shorter onboarding reporting period.",
      );
    const totals = {
      prepared: rows.length,
      invited: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      activated: 0,
      signedIn: 0,
      acted: 0,
      bounced: 0,
      selfSignup: 0,
    };
    for (const r of rows) {
      if (r.source === "signup") totals.selfSignup++;
      if (r.invited) totals.invited++;
      if (r.delivered) totals.delivered++;
      if (r.opened) totals.opened++;
      if (r.clicked) totals.clicked++;
      if (r.invited && r.ready_at) totals.activated++;
      if (r.invited && r.first_login_at) totals.signedIn++;
      if (r.invited && r.first_action_at) totals.acted++;
      if (r.bounced) totals.bounced++;
    }
    // Filter/paginate the private detail independently of cohort totals.
    const filtered = rows.filter((r) => {
      const matches = {
        all: true,
        invited: !!r.invited,
        delivered: !!r.delivered,
        opened: !!r.opened,
        clicked: !!r.clicked,
        activated: !!r.invited && !!r.ready_at,
        signedIn: !!r.invited && !!r.first_login_at,
        acted: !!r.invited && !!r.first_action_at,
      };
      return (
        matches[input.filter] &&
        (!input.query ||
          String(r.email).toLowerCase().includes(input.query.toLowerCase()) ||
          String(r.name).toLowerCase().includes(input.query.toLowerCase()))
      );
    });
    const result = filtered
      .slice(input.page * 25, input.page * 25 + 25)
      .map((r) => ({
        id: String(r.id),
        email: String(r.email),
        name: String(r.name),
        source: r.source as string | null,
        readyAt: r.ready_at ? new Date(r.ready_at).toISOString() : null,
        firstLoginAt: r.first_login_at
          ? new Date(r.first_login_at).toISOString()
          : null,
        firstAction: r.first_action as string | null,
        firstActionAt: r.first_action_at
          ? new Date(r.first_action_at).toISOString()
          : null,
        invited: !!r.invited,
        deliveryProblem: !!r.bounced,
        invitationFailed: !!r.invitation_failed,
        messages: (r.messages || []) as MailSummary[],
      }));
    return {
      installed: true as const,
      webhookConfigured: await emailReportsConfigured(tx),
      rows: result,
      hasMore: filtered.length > (input.page + 1) * 25,
      totals,
    };
  });
}
export type MailSummary = {
  id: string;
  recipient?: string;
  kind: string;
  state: string;
  createdAt: string;
  acceptedAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  suppressedAt: string | null;
  failedAt: string | null;
  attempts: number;
};
export type OnboardingReport = Awaited<ReturnType<typeof onboardingReport>>;

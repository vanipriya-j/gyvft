import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres, { type Sql } from "postgres";
import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  it,
  expect,
  vi,
} from "vitest";
let sql: Sql;
const state = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
vi.mock("@/lib/campaigns/transport", () => ({ sendCampaignBatch: state.send }));
import {
  scheduleCampaign,
  previewCampaign,
  campaignReport,
  processCampaigns,
  cancelCampaign,
} from "@/lib/campaigns/service";
import {
  claimCampaignPoints,
  pendingCampaignBonuses,
} from "@/lib/campaigns/credits";
import { campaignStorageReady } from "@/lib/campaigns/storage";
import { newYearCampaign } from "@/lib/campaigns/model";
import {
  campaignsFile,
  campaignsChecksum,
} from "@/lib/database/campaigns-activation";
import { migrationFiles } from "@/lib/database/migrations";
import { reconcileEarnings, walletTotals } from "@/lib/rewards/store";
import { saveCustomerMailEvent } from "@/lib/customer/mail-events";
import {
  recordEmailSignal,
  emailTrackingDestination,
} from "@/lib/customer/email-tracking";
import { POST } from "@/app/api/operations/campaigns/route";
import { GET as cron } from "@/app/api/cron/campaigns/route";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
const uri = process.env.TEST_ONBOARDING_DB_URL;
const schema = "campaigns_" + randomUUID().replaceAll("-", "");
const secret = "local-campaign-operator-only";
const customer = "gid://shopify/Customer/21";
let linked: string, unlinked: string;
async function due() {
  const id = randomUUID();
  await sql`INSERT INTO gyvft_customer_campaigns(id,name,subject,message,points,audience_cutoff,scheduled_at) VALUES(${id}::uuid,'Fictional New Year','Happy New Year','Thanks for being part of our story.',50,now()-interval '1 day',now()-interval '1 hour')`;
  return id;
}
describe("campaign contract", () => {
  it("packages one pinned private migration outside customer setup", async () => {
    expect(await migrationFiles("campaigns")).toEqual([campaignsFile]);
    expect(await migrationFiles("customer")).not.toContain(campaignsFile);
    expect(
      createHash("sha256")
        .update(readFileSync("supabase/migrations/" + campaignsFile))
        .digest("hex"),
    ).toBe(campaignsChecksum);
  });
  it("protects both operator and scheduled entrypoints", async () => {
    expect(
      (
        await POST(
          new Request("https://www.gyvft.com/api/operations/campaigns", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: '{"op":"status"}',
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await cron(new Request("https://www.gyvft.com/api/cron/campaigns")))
        .status,
    ).toBe(401);
  });
});
describe.skipIf(!uri)("customer campaigns in an isolated database", () => {
  beforeAll(async () => {
    const target = new URL(uri!);
    if (
      target.hostname !== "127.0.0.1" ||
      target.port !== "55447" ||
      target.pathname !== "/gyvft_gallery_test"
    )
      throw Error("Dedicated localhost fixture required");
    sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
    await sql.unsafe("CREATE SCHEMA " + schema);
    await sql.unsafe("SET search_path TO " + schema);
    await sql.unsafe(
      "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
    );
    for (const f of [
      "20261112000000_customer_portal.sql",
      "20261114000001_customer_accounts.sql",
      "20261125000001_d2c_rewards.sql",
      "20261130000001_customer_onboarding.sql",
      "20261130000003_reward_adjustments.sql",
    ])
      await sql.unsafe(readFileSync("supabase/migrations/" + f, "utf8"));
    expect(await campaignStorageReady(sql)).toBe(false);
    expect(await campaignReport()).toMatchObject({ installed: false });
    await sql.unsafe(
      readFileSync("supabase/migrations/" + campaignsFile, "utf8"),
    );
    vi.stubEnv("SETUP_SECRET", secret);
    vi.stubEnv("RESEND_API_KEY", "fixture-only");
    vi.stubEnv("CRON_SECRET", "fixture-cron-only");
    vi.stubEnv("DATABASE_URL", uri!);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://www.gyvft.com");
  });
  beforeEach(async () => {
    await sql.unsafe(
      "TRUNCATE gyvft_customer_accounts,gyvft_customer_campaigns CASCADE",
    );
    [{ id: linked }, { id: unlinked }] =
      await sql`INSERT INTO gyvft_customer_accounts(email,password_hash,created_at) VALUES('linked@example.test','unchanged',now()-interval '30 days'),('unlinked@example.test','unchanged',now()-interval '30 days') RETURNING id`;
    await sql`INSERT INTO gyvft_customer_accounts(email,password_hash,created_at,is_active) VALUES('inactive@example.test','unchanged',now()-interval '30 days',false),('late@example.test','unchanged',now(),true)`;
    await sql`INSERT INTO gyvft_customer_accounts(id,email,password_hash,created_at) VALUES(${demoAccountIds[0]}::uuid,'demo@example.test','unchanged',now()-interval '30 days')`;
    await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id,verified_email,verified_at) VALUES(${customer},'linked@example.test',${linked}::uuid,'linked@example.test',now())`;
    state.send
      .mockReset()
      .mockImplementation(async (_id: string, payload: unknown[]) =>
        payload.map(() => randomUUID()),
      );
  });
  afterAll(async () => {
    await sql?.end();
    vi.unstubAllEnvs();
  });
  it("previews without writes, schedules once and waits for the due date", async () => {
    const input = {
      ...newYearCampaign,
      scheduledAt: new Date(Date.now() + 86400000).toISOString(),
      audienceCutoff: new Date(Date.now() - 86400000).toISOString(),
    };
    expect(await previewCampaign(input)).toMatchObject({
      accounts: 2,
      totalPoints: 100,
    });
    expect(
      (await sql`SELECT count(*)::int n FROM gyvft_customer_campaigns`)[0].n,
    ).toBe(0);
    expect(await scheduleCampaign(input)).toMatchObject({ replayed: false });
    expect(await scheduleCampaign(input)).toMatchObject({ replayed: true });
    await expect(scheduleCampaign({ ...input, points: 51 })).rejects.toThrow(
      "already in use",
    );
    await processCampaigns();
    expect(state.send).not.toHaveBeenCalled();
    expect(
      (await sql`SELECT count(*)::int n FROM gyvft_campaign_recipients`)[0].n,
    ).toBe(0);
    await cancelCampaign(input.id);
    expect((await campaignReport()).campaigns[0].state).toBe("cancelled");
  });
  it("freezes the eligible audience, credits once and keeps unconnected bonuses claimable", async () => {
    const id = await due();
    expect(await processCampaigns()).toMatchObject({ credited: 1, batches: 1 });
    expect((await walletTotals(sql, customer)).available).toBe(50);
    expect(await pendingCampaignBonuses(sql, unlinked)).toMatchObject([
      { points: 50, name: "Fictional New Year" },
    ]);
    expect(await processCampaigns()).toMatchObject({ credited: 0, batches: 0 });
    expect(state.send).toHaveBeenCalledTimes(1);
    const report = await campaignReport(id);
    expect(report.campaigns[0]).toMatchObject({
      accounts: 2,
      credited: 1,
      sent: 2,
      state: "completed",
    });
    expect(
      (await sql`SELECT count(*)::int n FROM gyvft_reward_wallets`)[0].n,
    ).toBe(1);
    const later = "gid://shopify/Customer/22";
    await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id,verified_email,verified_at) VALUES(${later},'unlinked@example.test',${unlinked}::uuid,'unlinked@example.test',now())`;
    await sql.begin((tx) =>
      claimCampaignPoints(tx as unknown as Sql, unlinked),
    );
    await sql.begin((tx) =>
      claimCampaignPoints(tx as unknown as Sql, unlinked),
    );
    expect((await walletTotals(sql, later)).available).toBe(50);
    expect(await pendingCampaignBonuses(sql, unlinked)).toEqual([]);
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, later));
    expect((await walletTotals(sql, later)).available).toBe(50);
    expect(
      await sql`SELECT points,detail FROM gyvft_reward_ledger WHERE customer_id=${later}`,
    ).toMatchObject([{ points: 50, detail: "Campaign: Fictional New Year" }]);
    expect(
      (
        await sql`SELECT count(*)::int n FROM gyvft_reward_orders WHERE id LIKE 'gid://shopify/%'`
      )[0].n,
    ).toBe(0);
    await expect(cancelCampaign(id)).rejects.toThrow("has not started");
  });
  it("retries the identical frozen batch after an uncertain send and stops outside the safe window", async () => {
    await due();
    state.send.mockRejectedValueOnce(Error("CAMPAIGN_EMAIL_NETWORK_UNCERTAIN"));
    await processCampaigns();
    const first = state.send.mock.calls[0];
    await sql`UPDATE gyvft_campaign_mail_batches SET attempted_at=now()-interval '6 minutes'`;
    vi.stubEnv("RESEND_FROM_NAME", "Changed sender");
    await processCampaigns();
    expect(state.send.mock.calls[1]).toEqual(first);
    expect((await walletTotals(sql, customer)).available).toBe(50);
    const second = await due();
    state.send.mockRejectedValueOnce(Error("CAMPAIGN_EMAIL_NETWORK_UNCERTAIN"));
    await processCampaigns();
    await sql`UPDATE gyvft_campaign_mail_batches SET first_attempt_at=now()-interval '25 hours',attempted_at=now()-interval '25 hours' WHERE campaign_id=${second}::uuid`;
    const n = state.send.mock.calls.length;
    await processCampaigns();
    expect(state.send).toHaveBeenCalledTimes(n);
    expect(
      (
        await sql`SELECT state FROM gyvft_campaign_mail_batches WHERE campaign_id=${second}::uuid`
      )[0].state,
    ).toBe("held");
    const recipients =
      await sql`SELECT id,recipient FROM gyvft_campaign_recipients WHERE campaign_id=${second}::uuid`;
    for (const r of recipients)
      await saveCustomerMailEvent({
        type: "email.sent",
        created_at: new Date().toISOString(),
        data: {
          email_id: randomUUID(),
          to: [r.recipient],
          tags: { gyvft_campaign: r.id },
        },
      });
    await processCampaigns();
    expect(state.send).toHaveBeenCalledTimes(n);
    expect(
      (
        await sql`SELECT state FROM gyvft_campaign_mail_batches WHERE campaign_id=${second}::uuid`
      )[0].state,
    ).toBe("accepted");
  });
  it("suppresses failed addresses without removing their point entitlement and records only matching delivery events", async () => {
    await sql`INSERT INTO gyvft_customer_mail(account_id,recipient,kind,subject,bounced_at) VALUES(${unlinked}::uuid,'unlinked@example.test','aarla-welcome','fixture',now())`;
    const id = await due();
    await processCampaigns();
    expect(state.send.mock.calls[0][1]).toHaveLength(1);
    expect(await pendingCampaignBonuses(sql, unlinked)).toHaveLength(1);
    const [r] =
      await sql`SELECT * FROM gyvft_campaign_recipients WHERE campaign_id=${id}::uuid AND account_id=${linked}::uuid`;
    const event = {
      type: "email.delivered",
      created_at: new Date().toISOString(),
      data: {
        email_id: r.provider_id,
        to: ["wrong@example.test"],
        tags: { gyvft_campaign: r.id },
      },
    };
    await saveCustomerMailEvent(event);
    expect(
      (
        await sql`SELECT delivered_at FROM gyvft_campaign_recipients WHERE id=${r.id}::uuid`
      )[0].delivered_at,
    ).toBeNull();
    await saveCustomerMailEvent({
      ...event,
      data: { ...event.data, to: [r.recipient] },
    });
    await recordEmailSignal(r.id, "open");
    await recordEmailSignal(r.id, "click");
    expect((await campaignReport(id)).campaigns[0]).toMatchObject({
      delivered: 1,
      opened: 1,
      clicked: 1,
    });
    expect(await emailTrackingDestination(r.id)).toBe("/account/rewards");
    expect(await emailTrackingDestination(randomUUID())).toBeNull();
    const protectedTables =
      await sql`SELECT relrowsecurity FROM pg_class WHERE relnamespace=${schema}::regnamespace AND relname IN ('gyvft_customer_campaigns','gyvft_campaign_recipients','gyvft_campaign_mail_batches')`;
    expect(protectedTables.every((r) => r.relrowsecurity)).toBe(true);
  });
});

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres, { type Sql } from "postgres";
import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterAll,
} from "vitest";
import { native as nativeFixture } from "../fixtures/client-rollout";
import type { RolloutNativeCustomer } from "@/lib/rewards/client-rollout-model";
let sql: Sql;
const state = vi.hoisted(() => ({
  send: vi.fn(),
  shop: vi.fn(),
  migrate: vi.fn(),
}));
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
vi.mock("@/lib/database/migrations", () => ({
  runPendingMigrations: state.migrate,
}));
vi.mock("@/lib/customer/shopify", () => ({ shopifyRequest: state.shop }));
vi.mock("@/services/notifications/transports", () => ({
  sendNotificationEmail: state.send,
}));
import {
  enableRolloutInvitations,
  pauseRolloutInvitations,
  processRolloutInvitations,
  rolloutInvitationPreview,
  rolloutInvitationStatus,
  invitationAutomationInput,
} from "@/lib/customer/rollout-invitations";
import {
  queueCustomerWelcome,
  deliverWelcomeEmails,
} from "@/lib/customer/onboarding";
import { sendOperationsSetupEmail } from "@/lib/customer/operations-intake";
const uri = process.env.TEST_INVITATION_DB_URL,
  schema = "invitations_" + randomUUID().replaceAll("-", "");
let contacts: Map<string, RolloutNativeCustomer>;
const account = randomUUID(),
  customer = "gid://shopify/Customer/42";
describe.skipIf(!uri)(
  "automatic imported-customer invitations on dedicated local SQL",
  () => {
    beforeAll(async () => {
      const u = new URL(uri!);
      if (
        u.hostname !== "127.0.0.1" ||
        u.port !== "55447" ||
        u.pathname !== "/gyvft_gallery_test"
      )
        throw Error("Dedicated local invitation fixture only");
      sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
      await sql.unsafe(`CREATE SCHEMA ${schema};SET search_path TO ${schema}`);
      await sql.unsafe(
        "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
      );
      for (const f of [
        "20261112000000_customer_portal.sql",
        "20261114000001_customer_accounts.sql",
        "20261124000003_operations_intake.sql",
        "20261125000001_d2c_rewards.sql",
        "20261130000001_customer_onboarding.sql",
        "20261209000001_customer_rollout.sql",
        "20261210000001_rollout_invitations.sql",
      ])
        await sql.unsafe(readFileSync("supabase/migrations/" + f, "utf8"));
      await sql.unsafe(
        readFileSync(
          "supabase/migrations/20261119000001_gifting_journeys.sql",
          "utf8",
        ).match(
          /CREATE TABLE IF NOT EXISTS gyvft_customer_profiles[\s\S]+?\);/,
        )![0],
      );
      vi.stubEnv("SETUP_SECRET", "fictional-invitation-fixture-only");
      vi.stubEnv("RESEND_API_KEY", "fixture-no-network");
      vi.stubEnv("CRON_SECRET", "fixture-only");
      vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://www.gyvft.com");
    });
    async function add(
      id = customer,
      email = "fixture@example.test",
      accountId = account,
    ) {
      const n = nativeFixture(id);
      n.defaultEmailAddress = {
        emailAddress: email,
        validFormat: true,
        marketingState: "SUBSCRIBED",
      };
      contacts.set(id, n);
      await sql`INSERT INTO gyvft_customer_accounts(id,email,password_hash) VALUES(${accountId}::uuid,${email},'fictional-fixture-hash')`;
      await sql`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${accountId}::uuid,'Fixture Customer')`;
      await sql`INSERT INTO gyvft_operations_intakes(id,account_id,created_account,input_hash) VALUES(${randomUUID()}::uuid,${accountId}::uuid,true,'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff')`;
      await sql`INSERT INTO gyvft_customer_rollout(customer_id,name,email,source,source_hash,state,account_id,seen_at) VALUES(${id},'Fixture Customer',${email},${sql.json(JSON.parse(JSON.stringify(n)))},'fixture','imported',${accountId}::uuid,now()-interval '1 hour')`;
      return { id, email, accountId };
    }
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_customer_accounts,gyvft_customer_profiles,gyvft_operations_intakes,gyvft_customer_rollout,gyvft_customer_password_resets,gyvft_customer_setup_emails,gyvft_customer_mail,gyvft_customer_onboarding CASCADE",
      );
      await sql`UPDATE gyvft_reward_settings SET enabled=false,invite_enabled=false,invite_audience_before=NULL,invite_audience_limit=NULL,invite_daily_limit=50,invite_pause_until=NULL,invite_last_error=NULL,client_scan_completed_at=now()`;
      contacts = new Map();
      state.send
        .mockReset()
        .mockResolvedValue("fixture-provider-" + randomUUID());
      state.migrate.mockReset().mockResolvedValue([]);
      state.shop
        .mockReset()
        .mockImplementation(async (q: string, v: { ids: string[] }) => {
          if (!q.includes("query GYVFTClientInvitationContacts"))
            throw Error("Unexpected fixture provider query");
          return { nodes: v.ids.map((id) => contacts.get(id) || null) };
        });
      await add();
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    it("previews without enrollment or sending and validates bounded daily/audience inputs", async () => {
      expect(invitationAutomationInput.parse({})).toEqual({
        dailyLimit: 50,
        audienceLimit: null,
      });
      expect(() =>
        invitationAutomationInput.parse({ dailyLimit: 0 }),
      ).toThrow();
      expect((await rolloutInvitationPreview({})).eligible).toBe(1);
      expect(state.send).not.toHaveBeenCalled();
      expect((await rolloutInvitationStatus()).enabled).toBe(false);
      expect(
        (await sql`SELECT invite_state FROM gyvft_customer_rollout`)[0]
          .invite_state,
      ).toBe("not_queued");
    });
    it("enables explicitly, sends the branded tracked invitation once, and keeps both welcomes until setup", async () => {
      await enableRolloutInvitations({});
      expect(state.send).not.toHaveBeenCalled();
      expect(state.migrate).toHaveBeenCalledWith(
        sql,
        undefined,
        "rollout-invitations",
      );
      expect((await processRolloutInvitations()).sent).toBe(1);
      const first = state.send.mock.calls[0][0];
      expect(first.to).toBe("fixture@example.test");
      expect(first.html).toContain('alt="GYVFT"');
      expect(first.html).toContain('alt="Aarla"');
      expect(first.html).toContain("/api/email-tracking/");
      expect(first.tags[0].value).toBe(first.id);
      expect((await rolloutInvitationStatus()).counts).toMatchObject({
        sent: 1,
        queued: 0,
        activated: 0,
      });
      expect(
        (
          await sql`SELECT count(*)::int AS n FROM gyvft_customer_mail WHERE kind<>'invitation'`
        )[0].n,
      ).toBe(0);
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect(
        (await sql`SELECT enabled FROM gyvft_reward_settings`)[0].enabled,
      ).toBe(false);
    });
    it("excludes unsubscribed and business-held sources from enrollment", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await sql`UPDATE gyvft_customer_rollout SET source=jsonb_set(source,'{defaultEmailAddress,marketingState}','"UNSUBSCRIBED"') WHERE customer_id=${customer}`;
      await sql`UPDATE gyvft_customer_rollout SET flags=ARRAY['large_total_hold'] WHERE customer_id='gid://shopify/Customer/43'`;
      expect((await rolloutInvitationPreview({})).eligible).toBe(0);
      await enableRolloutInvitations({});
      expect((await processRolloutInvitations()).sent).toBe(0);
      expect(state.send).not.toHaveBeenCalled();
    });
    it("rechecks live consent and email before any provider request", async () => {
      await enableRolloutInvitations({});
      contacts.get(customer)!.defaultEmailAddress!.marketingState =
        "UNSUBSCRIBED";
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      expect(
        (
          await sql`SELECT invite_state,invite_reason FROM gyvft_customer_rollout`
        )[0],
      ).toMatchObject({
        invite_state: "skipped",
        invite_reason:
          "Aarla email preference does not permit this invitation.",
      });
    });
    it("does not send to a changed native address", async () => {
      await enableRolloutInvitations({});
      contacts.get(customer)!.defaultEmailAddress!.emailAddress =
        "changed@example.test";
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      expect((await rolloutInvitationStatus()).counts!.skipped).toBe(1);
    });
    it("respects the daily recipient limit and resumes other queued customers on a later day", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await enableRolloutInvitations({ dailyLimit: 1 });
      await processRolloutInvitations();
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect((await rolloutInvitationStatus()).counts).toMatchObject({
        sent: 1,
        queued: 1,
      });
      await sql`UPDATE gyvft_customer_rollout SET invite_attempted_at=now()-interval '1 day' WHERE invite_state='accepted'`;
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(2);
    });
    it("pauses and resumes the same audience without replacing invitation references", async () => {
      await enableRolloutInvitations({});
      const [r] = await sql`SELECT invite_id FROM gyvft_customer_rollout`;
      await pauseRolloutInvitations();
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      await enableRolloutInvitations({});
      await processRolloutInvitations();
      expect(state.send.mock.calls[0][0].id).toBe(r.invite_id);
    });
    it("skips invitations sent manually after enrollment instead of duplicating them", async () => {
      await enableRolloutInvitations({});
      await sendOperationsSetupEmail(account, randomUUID());
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect((await rolloutInvitationStatus()).counts!.skipped).toBe(1);
    });
    it("blocks a parallel manual replacement while an automated invitation is in flight", async () => {
      await enableRolloutInvitations({});
      state.send.mockImplementation(async () => {
        await expect(
          sendOperationsSetupEmail(account, randomUUID()),
        ).rejects.toThrow("automatic invitation");
        return "fixture-provider-race";
      });
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect((await rolloutInvitationStatus()).counts!.sent).toBe(1);
    });
    it("keeps uncertain retries on the same provider key and frozen message body", async () => {
      await enableRolloutInvitations({});
      state.send.mockRejectedValue({ code: "EMAIL_TIMEOUT", retryable: true });
      await processRolloutInvitations();
      const original = state.send.mock.calls[0][0];
      expect((await rolloutInvitationStatus()).counts).toMatchObject({
        sent: 0,
        queued: 1,
      });
      await sql`UPDATE gyvft_customer_rollout SET invite_next_at=now()-interval '1 minute'`;
      state.send.mockResolvedValue("fixture-provider-retry");
      await processRolloutInvitations();
      expect(state.send.mock.calls.at(-1)![0]).toEqual(original);
      expect((await rolloutInvitationStatus()).counts!.sent).toBe(1);
    });
    it("does not create a replacement after the safe retry window expires", async () => {
      await enableRolloutInvitations({});
      await sql`UPDATE gyvft_customer_rollout SET invite_first_attempt_at=now()-interval '24 hours',invite_attempts=1`;
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      expect((await rolloutInvitationStatus()).counts!.held).toBe(1);
    });
    it("preserves an accepted outbox receipt after a worker crash instead of sending again", async () => {
      await enableRolloutInvitations({});
      await processRolloutInvitations();
      await sql`UPDATE gyvft_customer_rollout SET invite_state='sending',invite_lease_until=now()-interval '1 minute',invite_first_attempt_at=now()-interval '24 hours'`;
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect((await rolloutInvitationStatus()).counts!.sent).toBe(1);
    });
    it("retains the queue when live customer preferences cannot be checked", async () => {
      await enableRolloutInvitations({});
      state.shop.mockRejectedValue(Error("fixture private upstream details"));
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      const s = await rolloutInvitationStatus();
      expect(s.counts!.queued).toBe(1);
      expect(s.lastError).not.toContain("private upstream");
      expect(
        (
          await sql`SELECT count(*)::int AS n FROM gyvft_customer_setup_emails`
        )[0].n,
      ).toBe(0);
    });
    it("stops on provider quota and leaves the rest queued", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await enableRolloutInvitations({});
      state.send.mockRejectedValue({
        code: "EMAIL_HTTP_429",
        providerCode: "daily_quota_exceeded",
        retryable: false,
      });
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      const s = await rolloutInvitationStatus();
      expect(s.counts).toMatchObject({ held: 1, queued: 1 });
      expect(s.pausedUntil).toBeTruthy();
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
    });
    it("skips customers who complete account setup before their queued invitation is sent", async () => {
      await enableRolloutInvitations({});
      await sql`INSERT INTO gyvft_customer_onboarding(account_id,source) VALUES(${account}::uuid,'signup')`;
      await processRolloutInvitations();
      expect(state.send).not.toHaveBeenCalled();
      expect((await rolloutInvitationStatus()).counts!.skipped).toBe(1);
    });
    it("keeps a selected audience fixed on resume and permits an explicitly previewed expansion", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await enableRolloutInvitations({ audienceLimit: 1 });
      expect((await rolloutInvitationStatus()).counts!.queued).toBe(1);
      await processRolloutInvitations();
      await enableRolloutInvitations({ audienceLimit: 1 });
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect(
        (await rolloutInvitationPreview({ audienceLimit: null })).eligible,
      ).toBe(1);
      await enableRolloutInvitations({ audienceLimit: null });
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(2);
    });

    it("sends the two welcome messages only after the automatic invitation is used for first setup", async () => {
      await enableRolloutInvitations({});
      await processRolloutInvitations();
      const [mail] =
        await sql`SELECT token_hash FROM gyvft_customer_setup_emails`;
      await sql.begin(async (t) => {
        const tx = t as unknown as Sql;
        await tx`UPDATE gyvft_customer_password_resets SET used_at=now() WHERE token_hash=${mail.token_hash}`;
        await queueCustomerWelcome(tx, account, "invitation", mail.token_hash);
        await queueCustomerWelcome(tx, account, "invitation", mail.token_hash);
      });
      expect(
        (
          await sql`SELECT count(*)::int AS n FROM gyvft_customer_mail WHERE kind<>'invitation'`
        )[0].n,
      ).toBe(2);
      state.send.mockImplementation(
        async (input: { id: string }) => "fixture-welcome-" + input.id,
      );
      expect(await deliverWelcomeEmails(account)).toMatchObject({
        accepted: 2,
      });
      expect(state.send).toHaveBeenCalledTimes(3);
    });
    it("reserves the daily limit across concurrent workers without holding a connection during native reads", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await enableRolloutInvitations({ dailyLimit: 1 });
      let unlock!: () => void, started!: () => void;
      const gate = new Promise<void>((r) => {
          unlock = r;
        }),
        seen = new Promise<void>((r) => {
          started = r;
        });
      const normal = state.shop.getMockImplementation()!;
      state.shop.mockImplementation(async (...args) => {
        started();
        await gate;
        return normal(...args);
      });
      const first = processRolloutInvitations();
      await seen;
      try {
        expect((await processRolloutInvitations()).sent).toBe(0);
        expect(state.send).not.toHaveBeenCalled();
      } finally {
        unlock();
      }
      await first;
      expect(state.send).toHaveBeenCalledTimes(1);
    });

    it("blocks a manual retry to an old recipient after the account email changes", async () => {
      const id = randomUUID();
      state.send.mockRejectedValue({
        code: "EMAIL_HTTP_503",
        retryable: false,
      });
      expect((await sendOperationsSetupEmail(account, id)).state).toBe(
        "failed",
      );
      await sql`UPDATE gyvft_customer_accounts SET email='changed@example.test' WHERE id=${account}::uuid`;
      await expect(sendOperationsSetupEmail(account, id)).rejects.toThrow(
        "previous address",
      );
      expect(state.send).toHaveBeenCalledTimes(1);
    });

    it("isolates a malformed native contact without blocking the remaining recipients", async () => {
      await add(
        "gid://shopify/Customer/43",
        "other@example.test",
        randomUUID(),
      );
      await enableRolloutInvitations({});
      contacts.get(customer)!.amountSpent.amount = "invalid";
      await processRolloutInvitations();
      expect(state.send).toHaveBeenCalledTimes(1);
      expect((await rolloutInvitationStatus()).counts).toMatchObject({
        sent: 1,
        skipped: 1,
      });
    });
  },
);

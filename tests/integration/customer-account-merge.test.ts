import { randomUUID } from "node:crypto";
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
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
import {
  previewAccountMerge,
  applyAccountMerge,
} from "@/lib/customer/account-merge";
import { operationsCustomerAccounts } from "@/lib/customer/operations-customers";
import { intakeCustomers } from "@/lib/customer/operations-intake";
import { listRewardCustomers } from "@/lib/rewards/operations-report";
import { emailTrackingDestination } from "@/lib/customer/email-tracking";
import { onboardingReport } from "@/lib/customer/onboarding-report";
import { walletTotals } from "@/lib/rewards/store";
import { POST } from "@/app/api/operations/intake/route";
import { accountMergeInput } from "@/lib/customer/account-merge-model";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
const uri = process.env.TEST_OPERATIONS_REWARDS_DB_URL,
  schema = "merge_" + randomUUID().replaceAll("-", "");
const native = "gid://shopify/Customer/41",
  oldEmail = "mistyped@example.test",
  keepEmail = "correct@example.test",
  secret = "local-merge-only-operator-secret";
let keep: string,
  duplicate: string,
  project: string,
  mail: string,
  notice: string;
const input = () => ({
  keepId: keep,
  duplicateId: duplicate,
  keepEmail,
  requestId: randomUUID(),
});
const rewardSnapshot = async () =>
  JSON.stringify(
    await sql`SELECT (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM gyvft_reward_orders r) orders,(SELECT jsonb_agg(to_jsonb(r) ORDER BY order_id) FROM gyvft_reward_lots r) lots,(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM gyvft_reward_ledger r) ledger,(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM gyvft_reward_coupons r) coupons`,
  );
const call = (body: unknown, auth = true) =>
  POST(
    new Request("https://www.gyvft.com/api/operations/intake", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(auth ? { "x-setup-secret": secret } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
describe.skipIf(!uri)(
  "unclaimed customer email merge in an isolated database",
  () => {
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
        "20261114000003_customer_observability.sql",
        "20261114000005_customer_dashboard.sql",
        "20261115000001_b2c_pilot.sql",
        "20261124000003_operations_intake.sql",
        "20261125000001_d2c_rewards.sql",
        "20261130000001_customer_onboarding.sql",
      ])
        await sql.unsafe(readFileSync("supabase/migrations/" + f, "utf8"));
      const gifting = readFileSync(
        "supabase/migrations/20261119000001_gifting_journeys.sql",
        "utf8",
      );
      await sql.unsafe(
        gifting.match(
          /CREATE TABLE IF NOT EXISTS gyvft_customer_profiles[\s\S]+?\);/,
        )![0],
      );
      await sql.unsafe(
        "ALTER TABLE customer_projects ADD COLUMN is_draft boolean DEFAULT false; CREATE TABLE fixture_private_notes(account_id uuid REFERENCES gyvft_customer_accounts(id),note text)",
      );
      vi.stubEnv("DATABASE_URL", uri!);
      vi.stubEnv("SETUP_SECRET", secret);
    });
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_customer_accounts,gyvft_reward_orders CASCADE",
      );
      [{ id: keep }, { id: duplicate }] =
        await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES(${keepEmail},'keep-password'),(${oldEmail},'old-password') RETURNING id`;
      await sql`INSERT INTO gyvft_customer_profiles(account_id,name,about) VALUES(${keep}::uuid,'Fictional customer','Keep this existing profile'),(${duplicate}::uuid,'Fictional customer','')`;
      await sql`INSERT INTO gyvft_operations_intakes(id,account_id,created_account,input_hash) VALUES(${randomUUID()}::uuid,${keep}::uuid,true,${"a".repeat(64)}),(${randomUUID()}::uuid,${duplicate}::uuid,true,${"b".repeat(64)})`;
      [{ id: project }] =
        await sql`INSERT INTO customer_projects(customer_email,customer_account_id,title,brief,kind) VALUES(${oldEmail},${duplicate}::uuid,'Fictional requirement','Retain the project and every attachment','enquiry') RETURNING id`;
      await sql`INSERT INTO gyvft_requirement_attachments(project_id,filename,mime_type,file_data,position) VALUES(${project}::uuid,'brief.pdf','application/pdf',${Buffer.from("%PDF-1.4 fixture only")},1)`;
      await sql`INSERT INTO gyvft_customer_password_resets(token_hash,account_id,expires_at) VALUES('source-reset',${duplicate}::uuid,now()+interval '7 days'),('keep-reset',${keep}::uuid,now()+interval '7 days')`;
      await sql`INSERT INTO gyvft_customer_sessions(token_hash,account_id,expires_at) VALUES('keep-session',${keep}::uuid,now()+interval '7 days')`;
      mail = randomUUID();
      await sql`INSERT INTO gyvft_customer_setup_emails(id,account_id,token_hash,token_ciphertext,recipient,expires_at,state) VALUES(${mail}::uuid,${duplicate}::uuid,'source-reset','historical-encrypted-token',${oldEmail},now()+interval '7 days','sent')`;
      await sql`INSERT INTO gyvft_customer_mail(id,account_id,recipient,kind,subject,state,accepted_at,bounced_at) VALUES(${mail}::uuid,${duplicate}::uuid,${oldEmail},'invitation','Fictional invitation','accepted',now(),now())`;
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id) VALUES(${native},${oldEmail},${duplicate}::uuid)`;
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES('gid://shopify/Order/41',${native},${oldEmail},now()-interval '30 days',now()-interval '30 days',now(),'d2c','fixture',500000,'one',true,true)`;
      await sql`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,spent,held,expired,available_at,expires_at) VALUES('gid://shopify/Order/41',${native},100,20,10,5,now()-interval '15 days',now()+interval '300 days')`;
      await sql`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${native},'earn',100,'fixture','Preserve original earning')`;
      const coupon = randomUUID();
      await sql`INSERT INTO gyvft_reward_coupons(id,customer_id,kind,code,points,minimum_paise,collection_id,state,expires_at) VALUES(${coupon}::uuid,${native},'points','GYVFTR-FIXTURE',10,4000,'all','active',now()+interval '1 day')`;
      await sql`INSERT INTO gyvft_reward_allocations(coupon_id,order_id,points) VALUES(${coupon}::uuid,'gid://shopify/Order/41',10)`;
      notice = randomUUID();
      await sql`INSERT INTO gyvft_customer_notifications(id,event_key,project_id,recipient,destination,subject) VALUES(${notice}::uuid,${randomUUID()},${project}::uuid,${oldEmail},'customer','Fictional update')`;
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    it("requires operator access, two accounts and explicit confirmation", async () => {
      expect(
        (await call({ op: "merge_preview", input: input() }, false)).status,
      ).toBe(401);
      expect(
        accountMergeInput.safeParse({ ...input(), duplicateId: keep }).success,
      ).toBe(false);
      expect(
        (
          await call({
            op: "merge_apply",
            input: input(),
            token: "x".repeat(100),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await sql`SELECT is_active FROM gyvft_customer_accounts WHERE id=${duplicate}::uuid`
        )[0].is_active,
      ).toBe(true);
    });
    it("previews without writes and merges once without adding or recalculating rewards", async () => {
      const i = input(),
        before = await rewardSnapshot();
      const p = await previewAccountMerge(i);
      expect(p).toMatchObject({
        projects: 1,
        invitations: 1,
        heldNotifications: 1,
        reverifyRewards: true,
        blockers: [],
        wallet: { id: native, available: 65, reserved: 10, spent: 20 },
      });
      expect(await rewardSnapshot()).toBe(before);
      expect(
        (
          await sql`SELECT is_active FROM gyvft_customer_accounts WHERE id=${duplicate}::uuid`
        )[0].is_active,
      ).toBe(true);
      expect(await applyAccountMerge(i, p.token)).toMatchObject({
        merged: true,
        replayed: false,
        reverifyRewards: true,
      });
      expect(await rewardSnapshot()).toBe(before);
      expect(await walletTotals(sql, native)).toMatchObject({
        available: 65,
        reserved: 10,
        spent: 20,
      });
      expect(
        await sql`SELECT email,password_hash,is_active FROM gyvft_customer_accounts WHERE id=${keep}::uuid`,
      ).toMatchObject([
        { email: keepEmail, password_hash: "keep-password", is_active: true },
      ]);
      expect(
        (
          await sql`SELECT is_active FROM gyvft_customer_accounts WHERE id=${duplicate}::uuid`
        )[0].is_active,
      ).toBe(false);
      expect(
        await sql`SELECT customer_account_id,customer_email FROM customer_projects WHERE id=${project}::uuid`,
      ).toMatchObject([
        { customer_account_id: keep, customer_email: keepEmail },
      ]);
      expect(
        (
          await sql`SELECT file_data FROM gyvft_requirement_attachments WHERE project_id=${project}::uuid`
        )[0].file_data,
      ).toEqual(Buffer.from("%PDF-1.4 fixture only"));
      expect(
        await sql`SELECT account_id,email,verified_at FROM gyvft_reward_wallets WHERE customer_id=${native}`,
      ).toMatchObject([
        { account_id: keep, email: keepEmail, verified_at: null },
      ]);
      expect(
        await sql`SELECT account_id,recipient,bounced_at FROM gyvft_customer_mail WHERE id=${mail}::uuid`,
      ).toMatchObject([
        { account_id: keep, recipient: oldEmail, bounced_at: expect.any(Date) },
      ]);
      expect(await emailTrackingDestination(mail)).toBeNull();
      const onboarding = await onboardingReport({ days: 0 });
      expect(onboarding.rows).toHaveLength(1);
      expect(onboarding.rows[0]).toMatchObject({
        id: keep,
        invited: false,
        deliveryProblem: false,
        messages: [{ recipient: oldEmail, bouncedAt: expect.any(String) }],
      });
      expect(
        (
          await sql`SELECT used_at FROM gyvft_customer_password_resets WHERE token_hash='source-reset'`
        )[0].used_at,
      ).not.toBeNull();
      expect(
        (
          await sql`SELECT used_at FROM gyvft_customer_password_resets WHERE token_hash='keep-reset'`
        )[0].used_at,
      ).toBeNull();
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_customer_sessions WHERE account_id=${keep}::uuid`
        )[0].n,
      ).toBe(1);
      expect(
        await sql`SELECT state,attempts,recipient FROM gyvft_customer_notifications WHERE id=${notice}::uuid`,
      ).toMatchObject([{ state: "failed", attempts: 8, recipient: oldEmail }]);
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_operations_intakes WHERE account_id=${keep}::uuid AND created_account`
        )[0].n,
      ).toBe(1);
      expect(
        (await operationsCustomerAccounts("", 0)).customers.map((c) => c.id),
      ).toEqual([keep]);
      expect((await intakeCustomers("")).map((c) => c.id)).toEqual([keep]);
      expect(
        (await listRewardCustomers("", 0)).customers.map((c) => c.accountId),
      ).toEqual([keep]);
      expect(await applyAccountMerge(i, "response-was-lost")).toMatchObject({
        merged: true,
        replayed: true,
      });
      expect(await rewardSnapshot()).toBe(before);
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_customer_events WHERE metadata->>'operation'='customer-email-merge'`
        )[0].n,
      ).toBe(1);
    });
    it("preserves an existing verified wallet on the kept account", async () => {
      await sql`UPDATE gyvft_reward_wallets SET account_id=${keep}::uuid,email=${keepEmail},verified_email=${keepEmail},verified_at=now() WHERE customer_id=${native}`;
      const i = input(),
        p = await previewAccountMerge(i);
      expect(p.reverifyRewards).toBe(false);
      const [before] =
        await sql`SELECT verified_at FROM gyvft_reward_wallets WHERE customer_id=${native}`;
      await applyAccountMerge(i, p.token);
      expect(
        (
          await sql`SELECT verified_at FROM gyvft_reward_wallets WHERE customer_id=${native}`
        )[0].verified_at,
      ).toEqual(before.verified_at);
    });
    it("rejects stale or tampered previews and mismatched destination emails atomically", async () => {
      const i = input(),
        p = await previewAccountMerge(i),
        before = await rewardSnapshot();
      await expect(applyAccountMerge(i, p.token + "changed")).rejects.toThrow(
        "preview changed or expired",
      );
      await sql`UPDATE gyvft_reward_lots SET held=held+1 WHERE customer_id=${native}`;
      await expect(applyAccountMerge(i, p.token)).rejects.toThrow(
        "records or points changed",
      );
      await expect(
        previewAccountMerge({ ...i, keepEmail: oldEmail }),
      ).rejects.toThrow("email on the account to keep changed");
      expect(
        (
          await sql`SELECT is_active FROM gyvft_customer_accounts WHERE id=${duplicate}::uuid`
        )[0].is_active,
      ).toBe(true);
      expect(
        (
          await sql`SELECT used_at FROM gyvft_customer_password_resets WHERE token_hash='source-reset'`
        )[0].used_at,
      ).toBeNull();
      expect(await rewardSnapshot()).not.toBe(before);
    });
    it.each([
      "session",
      "reset",
      "private",
      "profile",
      "different-native",
      "sending",
      "notification",
    ] as const)(
      "blocks unsafe %s activity before moving records",
      async (kind) => {
        if (kind === "session")
          await sql`INSERT INTO gyvft_customer_sessions(token_hash,account_id,expires_at) VALUES('source-session',${duplicate}::uuid,now()+interval '1 day')`;
        if (kind === "reset")
          await sql`UPDATE gyvft_customer_password_resets SET used_at=now() WHERE token_hash='source-reset'`;
        if (kind === "private")
          await sql`INSERT INTO fixture_private_notes(account_id,note) VALUES(${duplicate}::uuid,'Never lose this')`;
        if (kind === "profile")
          await sql`UPDATE gyvft_customer_profiles SET about='Personal profile' WHERE account_id=${duplicate}::uuid`;
        if (kind === "different-native")
          await sql`UPDATE gyvft_customer_accounts SET shopify_customer_id='gid://shopify/Customer/999' WHERE id=${keep}::uuid`;
        if (kind === "sending")
          await sql`UPDATE gyvft_customer_setup_emails SET state='sending',attempted_at=now() WHERE id=${mail}::uuid`;
        if (kind === "notification")
          await sql`UPDATE gyvft_customer_notifications SET state='sending' WHERE id=${notice}::uuid`;
        const i = input(),
          p = await previewAccountMerge(i);
        expect(p.blockers.length).toBeGreaterThan(0);
        expect(p.token).toBe("");
        expect(
          (
            await sql`SELECT customer_account_id FROM customer_projects WHERE id=${project}::uuid`
          )[0].customer_account_id,
        ).toBe(duplicate);
      },
    );
    it("excludes demos and prevents reusing another action reference", async () => {
      await expect(
        previewAccountMerge({ ...input(), duplicateId: demoAccountIds[0] }),
      ).rejects.toThrow("Sample accounts");
      const i = input(),
        p = await previewAccountMerge(i);
      await sql`INSERT INTO gyvft_customer_events(id,event_type,account_id,request_id,metadata) VALUES(${i.requestId}::uuid,'message.sent',${keep}::uuid,${randomUUID()}::uuid,'{}')`;
      await expect(applyAccountMerge(i, p.token)).rejects.toThrow(
        "reference is already in use",
      );
      expect(
        (
          await sql`SELECT is_active FROM gyvft_customer_accounts WHERE id=${duplicate}::uuid`
        )[0].is_active,
      ).toBe(true);
    });
  },
);

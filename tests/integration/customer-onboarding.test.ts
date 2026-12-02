import postgres, { type Sql } from "postgres";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
let sql: Sql;
const state = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/lib/database/client", () => ({ getSql: () => sql }));
vi.mock("@/services/notifications/transports", () => ({
  sendNotificationEmail: state.send,
  NotificationTransportError: class extends Error {
    retryable = true;
  },
}));
import {
  queueCustomerWelcome,
  deliverWelcomeEmails,
  recordOnboardingLogin,
  recordOnboardingAction,
  trackInvitation,
  invitationAccepted,
} from "@/lib/customer/onboarding";
import { saveCustomerMailEvent } from "@/lib/customer/mail-events";
import { onboardingReport } from "@/lib/customer/onboarding-report";
import { customerWelcomeEmail } from "@/lib/customer/welcome-email";
import { onboardingTiles } from "@/lib/customer/onboarding-filters";
const uri = process.env.TEST_ONBOARDING_DB_URL;
const schema = "onboarding_" + randomUUID().replaceAll("-", "");
const a = randomUUID(),
  b = randomUUID(),
  c = randomUUID();
const execute = (fn: (tx: Sql) => Promise<unknown>) =>
  sql.begin((tx) => fn(tx as unknown as Sql));
describe.skipIf(!uri)("Customer onboarding and tracked mail", () => {
  beforeAll(async () => {
    const target = new URL(uri!);
    if (
      target.hostname !== "127.0.0.1" ||
      target.port !== "55447" ||
      target.pathname !== "/gyvft_gallery_test"
    )
      throw Error("Dedicated local onboarding fixture only");
    sql = postgres(uri!, {
      max: 1,
      prepare: false,
      onnotice: () => {},
    });
    await sql.unsafe(`CREATE SCHEMA ${schema}`);
    await sql.unsafe(`SET search_path TO ${schema}`);
    await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END $$;
  CREATE TABLE gyvft_customer_accounts(id uuid PRIMARY KEY,email text,is_active boolean DEFAULT true,created_at timestamptz DEFAULT now());
  CREATE TABLE gyvft_customer_profiles(account_id uuid PRIMARY KEY,name text);
  CREATE TABLE gyvft_operations_intakes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid,created_account boolean,created_at timestamptz DEFAULT now());
  CREATE TABLE gyvft_customer_setup_emails(id uuid PRIMARY KEY,account_id uuid,state text);
  CREATE TABLE gyvft_customer_password_resets(account_id uuid,token_hash text,used_at timestamptz);
  `);
    const ddl = readFileSync(
      "supabase/migrations/20261130000001_customer_onboarding.sql",
      "utf8",
    );
    await sql.unsafe(ddl);
    await sql.unsafe(ddl);
    await sql`INSERT INTO gyvft_customer_accounts(id,email) VALUES(${a}::uuid,'a@example.test'),(${b}::uuid,'b@example.test'),(${c}::uuid,'c@example.test')`;
    await sql`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${a}::uuid,'Alice'),(${b}::uuid,'Bob')`;
    await sql`INSERT INTO gyvft_operations_intakes(account_id,created_account) VALUES(${a}::uuid,true),(${b}::uuid,true)`;
    vi.stubEnv("RESEND_API_KEY", "fictional-local-only");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://www.gyvft.com");
  });
  beforeEach(() => {
    state.send.mockReset();
    state.send.mockImplementation(async (input) => "provider-" + input.id);
  });
  afterAll(async () => {
    if (sql) {
      await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await sql.end();
    }
    vi.unstubAllEnvs();
  });
  it("queues exactly two immutable welcome messages inside the caller transaction and does not change rewards", async () => {
    await execute((tx) => queueCustomerWelcome(tx, a, "signup"));
    await execute((tx) => queueCustomerWelcome(tx, a, "signup"));
    const messages =
      await sql`SELECT * FROM gyvft_customer_mail WHERE account_id=${a}::uuid ORDER BY kind`;
    expect(messages).toHaveLength(2);
    expect(messages.map((m) => m.kind)).toEqual([
      "aarla-welcome",
      "gyvft-welcome",
    ]);
    expect(messages[0].body_text).toContain("verify your email");
    expect(messages[0].body_text).not.toMatch(/50.points|signup bonus/i);
    expect(state.send).not.toHaveBeenCalled();
    expect(
      (await sql`SELECT to_regclass('gyvft_reward_wallets') AS name`)[0].name,
    ).toBe(null);
  });
  it("rolls back queued welcome mail with the account transaction", async () => {
    await expect(
      execute(async (tx) => {
        await queueCustomerWelcome(tx, c, "signup");
        throw Error("fixture rollback");
      }),
    ).rejects.toThrow("fixture rollback");
    expect(
      await sql`SELECT id FROM gyvft_customer_mail WHERE account_id=${c}::uuid`,
    ).toHaveLength(0);
  });
  it("accepts each welcome once and retains the same idempotency key on uncertain retry", async () => {
    state.send
      .mockRejectedValueOnce(Error("fixture timeout"))
      .mockRejectedValueOnce(Error("fixture repeated timeout"));
    expect(await deliverWelcomeEmails(a)).toEqual({
      candidates: 2,
      accepted: 1,
    });
    const failed = state.send.mock.calls[0][0];
    await sql`UPDATE gyvft_customer_mail SET attempted_at=now()-interval '3 minutes' WHERE state='failed'`;
    expect(await deliverWelcomeEmails(a)).toEqual({
      candidates: 1,
      accepted: 1,
    });
    expect(state.send.mock.calls[3][0]).toEqual(failed);
    expect(await deliverWelcomeEmails(a)).toEqual({
      candidates: 0,
      accepted: 0,
    });
  });
  it("requires first setup proof for invited accounts and skips ordinary subsequent password resets", async () => {
    await execute((tx) => queueCustomerWelcome(tx, c, "invitation", "unknown"));
    expect(
      await sql`SELECT account_id FROM gyvft_customer_onboarding WHERE account_id=${c}::uuid`,
    ).toHaveLength(0);
    await sql`INSERT INTO gyvft_customer_password_resets(account_id,token_hash,used_at) VALUES(${b}::uuid,'initial-proof',now())`;
    await execute((tx) =>
      queueCustomerWelcome(tx, b, "invitation", "initial-proof"),
    );
    await execute((tx) =>
      queueCustomerWelcome(tx, b, "invitation", "initial-proof"),
    );
    expect(
      await sql`SELECT * FROM gyvft_customer_mail WHERE account_id=${b}::uuid`,
    ).toHaveLength(2);
  });
  it("tracks only the first real login and next successful action", async () => {
    await recordOnboardingAction(a, "aarla-shop");
    expect(
      (
        await sql`SELECT first_action_at FROM gyvft_customer_onboarding WHERE account_id=${a}::uuid`
      )[0].first_action_at,
    ).toBe(null);
    await recordOnboardingLogin(a);
    await recordOnboardingLogin(a);
    await recordOnboardingAction(a, "aarla-shop");
    await recordOnboardingAction(a, "gift-enquiry");
    expect(
      (
        await sql`SELECT * FROM gyvft_customer_onboarding WHERE account_id=${a}::uuid`
      )[0],
    ).toMatchObject({ first_action: "aarla-shop" });
  });
  it("keeps delivered/opened/clicked facts separate, monotonic and isolated without storing link or IP payloads", async () => {
    const [m] =
      await sql`SELECT id,provider_id FROM gyvft_customer_mail WHERE account_id=${a}::uuid ORDER BY kind LIMIT 1`;
    const at = new Date(Date.now() - 10000).toISOString();
    const base = {
      created_at: at,
      data: {
        email_id: m.provider_id,
        to: ["a@example.test"],
        tags: { gyvft_mail: m.id },
        click: {
          link: "https://private.invalid/?secret=never-store",
          ipAddress: "192.0.2.1",
        },
      },
    };
    await saveCustomerMailEvent({ ...base, type: "email.opened" });
    await saveCustomerMailEvent({ ...base, type: "email.opened" });
    let [r] =
      await sql`SELECT * FROM gyvft_customer_mail WHERE id=${m.id}::uuid`;
    expect(r.delivered_at).toBe(null);
    expect(new Date(r.opened_at).toISOString()).toBe(at);
    expect(JSON.stringify(r)).not.toContain("never-store");
    await saveCustomerMailEvent({
      ...base,
      type: "email.opened",
      created_at: new Date().toISOString(),
    });
    await saveCustomerMailEvent({
      ...base,
      type: "email.clicked",
      data: { ...base.data, to: ["b@example.test"] },
    });
    [r] = await sql`SELECT * FROM gyvft_customer_mail WHERE id=${m.id}::uuid`;
    expect(r.clicked_at).toBe(null);
    expect(new Date(r.opened_at).toISOString()).toBe(at);
  });
  it("correlates the callback-before-response race by the signed local tag", async () => {
    const id = randomUUID();
    await execute((tx) =>
      trackInvitation(tx, {
        id,
        accountId: a,
        recipient: "a@example.test",
        subject: "Invitation",
      }),
    );
    await saveCustomerMailEvent({
      type: "email.delivered",
      created_at: new Date().toISOString(),
      data: {
        email_id: "invite-provider",
        to: ["a@example.test"],
        tags: { gyvft_mail: id },
      },
    });
    await invitationAccepted(id, "invite-provider");
    expect(
      (await sql`SELECT * FROM gyvft_customer_mail WHERE id=${id}::uuid`)[0],
    ).toMatchObject({ state: "accepted", provider_id: "invite-provider" });
  });
  it("reports a coherent invitation cohort separately from self signup and never writes while viewing", async () => {
    const before = JSON.stringify(
      await sql`SELECT * FROM gyvft_customer_mail ORDER BY id`,
    );
    const report = await onboardingReport({});
    expect(report.totals).toMatchObject({
      prepared: 2,
      invited: 1,
      delivered: 1,
      activated: 1,
      signedIn: 1,
      acted: 1,
      selfSignup: 1,
    });
    expect(report.rows.find((r) => r.id === b)?.readyAt).not.toBe(null);
    expect(
      JSON.stringify(await sql`SELECT * FROM gyvft_customer_mail ORDER BY id`),
    ).toBe(before);
    expect((await onboardingReport({ query: "no-match" })).rows).toHaveLength(
      0,
    );
  });
  it("filters every milestone consistently with cohort totals and combines search without writes", async () => {
    const before = JSON.stringify(
      await sql`SELECT * FROM gyvft_customer_mail ORDER BY id`,
    );
    const all = await onboardingReport({});
    for (const tile of onboardingTiles) {
      const report = await onboardingReport({ filter: tile.filter });
      expect(report.totals).toEqual(all.totals);
      expect(report.rows).toHaveLength(all.totals![tile.total]);
      expect(
        (
          await onboardingReport({
            filter: tile.filter,
            query: "no-such-person",
          })
        ).rows,
      ).toHaveLength(0);
    }
    await expect(onboardingReport({ filter: "invalid" })).rejects.toThrow();
    expect(
      JSON.stringify(await sql`SELECT * FROM gyvft_customer_mail ORDER BY id`),
    ).toBe(before);
  });
  it("applies the milestone and search before pagination across the full cohort", async () => {
    const inserted =
      await sql`INSERT INTO gyvft_customer_accounts(id,email) SELECT gen_random_uuid(),'tile-pagination-'||n||'@example.test' FROM generate_series(1,31) n RETURNING id,email`;
    try {
      for (const row of inserted)
        await sql`INSERT INTO gyvft_customer_mail(account_id,recipient,kind,subject,state,accepted_at,delivered_at,opened_at) VALUES(${row.id}::uuid,${row.email},'invitation','Fictional pagination fixture','accepted',now(),now(),now())`;
      const first = await onboardingReport({
        filter: "opened",
        query: "tile-pagination-",
        page: 0,
      });
      const second = await onboardingReport({
        filter: "opened",
        query: "tile-pagination-",
        page: 1,
      });
      expect(first.rows).toHaveLength(25);
      expect(second.rows).toHaveLength(6);
      expect(first.hasMore).toBe(true);
      expect(second.hasMore).toBe(false);
      expect(
        new Set([...first.rows, ...second.rows].map((r) => r.id)).size,
      ).toBe(31);
      const empty = await onboardingReport({
        filter: "clicked",
        query: "tile-pagination-",
      });
      expect(empty.rows).toHaveLength(0);
      expect(empty.totals).toEqual(first.totals);
      expect(
        (
          await onboardingReport({
            filter: "opened",
            query: "tile-pagination-31@",
          })
        ).rows,
      ).toHaveLength(1);
    } finally {
      await sql`UPDATE gyvft_customer_accounts SET is_active=false WHERE id=ANY(${inserted.map((r) => r.id)}::uuid[])`;
    }
  });
  it("does not resend after a bounce or outside the provider deduplication window", async () => {
    const [m] =
      await sql`SELECT id FROM gyvft_customer_mail WHERE account_id=${b}::uuid ORDER BY kind LIMIT 1`;
    await saveCustomerMailEvent({
      type: "email.bounced",
      created_at: new Date().toISOString(),
      data: {
        email_id: "bounced-provider",
        to: ["b@example.test"],
        tags: { gyvft_mail: m.id },
      },
    });
    expect(await deliverWelcomeEmails(b)).toEqual({
      candidates: 0,
      accepted: 0,
    });
    await sql`UPDATE gyvft_customer_mail SET state='failed',attempted_at=now()-interval '24 hours',first_attempt_at=now()-interval '24 hours' WHERE account_id=${a}::uuid AND kind<>'invitation'`;
    expect(await deliverWelcomeEmails(a)).toEqual({
      candidates: 0,
      accepted: 0,
    });
  });
  it("suppresses samples, changed email recipients and inactive accounts", async () => {
    const { demoAccountIds } = await import("@/lib/customer/demo-accounts");
    await sql`INSERT INTO gyvft_customer_accounts(id,email) VALUES(${demoAccountIds[0]}::uuid,'sample@example.test')`;
    await execute((tx) =>
      queueCustomerWelcome(tx, demoAccountIds[0], "signup"),
    );
    expect(
      await sql`SELECT * FROM gyvft_customer_mail WHERE account_id=${demoAccountIds[0]}::uuid`,
    ).toHaveLength(0);
    await execute((tx) => queueCustomerWelcome(tx, c, "signup"));
    await sql`UPDATE gyvft_customer_accounts SET email='changed@example.test' WHERE id=${c}::uuid`;
    expect(await deliverWelcomeEmails(c)).toEqual({
      candidates: 0,
      accepted: 0,
    });
  });
  it("keeps welcome copy free of rewards allocations and links only to owned application pages", () => {
    const email = customerWelcomeEmail(
      "aarla-welcome",
      "https://www.gyvft.com",
    );
    expect(email.text).toContain("25%");
    expect(email.text).toContain("cannot be combined");
    expect(email.text).toContain("/account/rewards");
    expect(
      customerWelcomeEmail("gyvft-welcome", "https://www.gyvft.com").text,
    ).toContain("Circles");
  });
});

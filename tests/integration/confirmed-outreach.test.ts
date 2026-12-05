import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres, { type Sql } from "postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

let sql: Sql;
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
import { confirmedOutreach } from "@/lib/customer/confirmed-outreach";
import { callOperationTool } from "@/lib/mcp/operations";
import { operationTools } from "@/lib/mcp/operation-tools";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
import { operationsPolicy } from "@/lib/operations/policy";

const uri = process.env.TEST_CONFIRMED_OUTREACH_DB_URL;
const schema = "outreach_" + randomUUID().replaceAll("-", "");
const actor = { id: randomUUID(), scopes: ["gyvft:operations:read"] };

describe.skipIf(!uri)("confirmed outreach on a disposable database", () => {
  beforeAll(async () => {
    const url = new URL(uri!);
    if (
      !["localhost", "127.0.0.1"].includes(url.hostname) ||
      url.pathname !== "/gyvft_gallery_test"
    )
      throw Error("Requires dedicated localhost fixture");
    sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
    await sql.unsafe(`CREATE SCHEMA ${schema}`);
    await sql.unsafe(`SET search_path TO ${schema}`);
    await sql.unsafe(
      "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
    );
    await sql.unsafe("CREATE TABLE customer_projects(id uuid PRIMARY KEY)");
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261114000001_customer_accounts.sql",
        "utf8",
      ),
    );
    // Use the real profile table definition without unrelated journey dependencies.
    const journeys = readFileSync(
      "supabase/migrations/20261119000001_gifting_journeys.sql",
      "utf8",
    );
    await sql.unsafe(
      journeys.slice(
        journeys.indexOf("CREATE TABLE"),
        journeys.indexOf("CREATE TABLE IF NOT EXISTS gyvft_customer_people"),
      ),
    );
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261114000003_customer_observability.sql",
        "utf8",
      ),
    );
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261130000001_customer_onboarding.sql",
        "utf8",
      ),
    );
  });
  beforeEach(async () => {
    await sql.unsafe("TRUNCATE gyvft_customer_accounts CASCADE");
  });
  afterAll(async () => {
    await sql?.end();
  });

  async function customer(name = "Retail fixture", id: string = randomUUID()) {
    const email = id + "@example.test";
    await sql`INSERT INTO gyvft_customer_accounts(id,email,password_hash) VALUES(${id},${email},'fixture')`;
    await sql`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${id},${name})`;
    return { id, email };
  }
  async function invitation(
    c: { id: string; email: string },
    recipient = c.email,
  ) {
    const id = randomUUID();
    await sql`INSERT INTO gyvft_customer_mail(id,account_id,recipient,kind,subject,state,accepted_at,provider_id) VALUES(${id},${c.id},${recipient},'invitation','Fixture','accepted',now(),${randomUUID()})`;
    return id;
  }
  async function whatsapp(c: { id: string }, code = "WHATSAPP_INTRO_SENT") {
    const id = randomUUID();
    await sql`INSERT INTO gyvft_customer_events(id,event_type,account_id,request_id,metadata) VALUES(${id},'message.sent',${c.id},${randomUUID()},${sql.json({ operation: "operations-whatsapp", code })})`;
    return id;
  }
  it("returns individual provider proof, optional explicit WhatsApp evidence and no fabricated registration", async () => {
    const c = await customer();
    const mail = await invitation(c);
    const event = await whatsapp(c);
    const report = await confirmedOutreach({});
    expect(report.customers).toHaveLength(1);
    expect(report.customers[0]).toMatchObject({
      customer_id: c.id,
      email: c.email,
      registered_at: null,
      email_confirmation: {
        message_id: mail,
        recipient: c.email,
        status: "accepted_by_provider",
        delivered_at: null,
      },
      whatsapp_confirmation: {
        event_id: event,
        status: "sent_mark_recorded",
        source: "operations_sent_mark",
      },
    });
    expect(
      report.customers[0].email_confirmation.provider_message_id,
    ).toBeTruthy();
    expect(report.customers[0].email_confirmation.sent_at).toBeTruthy();
    expect(
      (await confirmedOutreach({ email_confirmation: "delivered" })).customers,
    ).toEqual([]);
    await sql`UPDATE gyvft_customer_mail SET delivered_at=now() WHERE id=${mail}`;
    expect(
      (await confirmedOutreach({ email_confirmation: "delivered" }))
        .customers[0].email_confirmation.status,
    ).toBe("delivered");
  });
  it("does not substitute cohort membership, welcome emails, opens or clicks for an invitation send", async () => {
    const c = await customer();
    await sql`INSERT INTO gyvft_customer_onboarding(account_id,source) VALUES(${c.id},'invitation')`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
    const mail = await invitation(c);
    await sql`UPDATE gyvft_customer_mail SET kind='gyvft-welcome' WHERE id=${mail}`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
    await sql`UPDATE gyvft_customer_mail SET kind='invitation',state='pending',accepted_at=NULL,provider_id=NULL,opened_at=now(),clicked_at=now() WHERE id=${mail}`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
  });
  it.each(["bounced_at", "complained_at", "suppressed_at", "failed_at"])(
    "excludes adverse delivery evidence: %s",
    async (column) => {
      const c = await customer();
      const mail = await invitation(c);
      await sql.unsafe(
        `UPDATE gyvft_customer_mail SET ${column}=now() WHERE id=$1`,
        [mail],
      );
      expect((await confirmedOutreach({})).customers).toEqual([]);
    },
  );
  it("requires both an accepted timestamp and provider message ID", async () => {
    const c = await customer();
    const mail = await invitation(c);
    await sql`UPDATE gyvft_customer_mail SET provider_id=NULL WHERE id=${mail}`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
    await sql`UPDATE gyvft_customer_mail SET provider_id='fixture',accepted_at=NULL WHERE id=${mail}`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
  });
  it("checks the latest invitation for the current email and excludes a later failed retry", async () => {
    const c = await customer();
    await invitation(c, "old-typo@example.test");
    expect((await confirmedOutreach({})).customers).toEqual([]);
    const current = await invitation(c);
    expect((await confirmedOutreach({})).customers).toHaveLength(1);
    const retry = await invitation(c);
    await sql`UPDATE gyvft_customer_mail SET state='failed',created_at=now()+interval '1 minute' WHERE id=${retry}`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
    await sql`DELETE FROM gyvft_customer_mail WHERE id=${retry}`;
    expect(
      (await confirmedOutreach({})).customers[0].email_confirmation.message_id,
    ).toBe(current);
  });
  it("returns email-only contacts but requires the exact saved introduction mark when requested", async () => {
    const c = await customer();
    await invitation(c);
    expect(
      (await confirmedOutreach({})).customers[0].whatsapp_confirmation,
    ).toBeNull();
    await whatsapp(c, "WHATSAPP_SIGNUP_SENT");
    await whatsapp(c, "WHATSAPP_INTRO_OPENED");
    expect(
      (await confirmedOutreach({ require_whatsapp: true })).customers,
    ).toEqual([]);
    await whatsapp(c);
    expect(
      (await confirmedOutreach({ require_whatsapp: true })).customers,
    ).toHaveLength(1);
  });
  it("excludes inactive, merged and fictional demo accounts", async () => {
    const inactive = await customer(),
      merged = await customer(),
      demo = await customer("Demo", demoAccountIds[0]);
    for (const c of [inactive, merged, demo]) await invitation(c);
    await sql`UPDATE gyvft_customer_accounts SET is_active=false WHERE id=${inactive.id}`;
    await sql`INSERT INTO gyvft_customer_events(event_type,account_id,request_id,metadata) VALUES('setup.completed',${merged.id},${merged.id},${sql.json({ operation: "customer-email-merge", code: "CUSTOMER_EMAIL_MERGED" })})`;
    expect((await confirmedOutreach({})).customers).toEqual([]);
  });
  it("keeps business holds aside and paginates even when a page only contains a held business", async () => {
    // Fictional fixture names; one matches the owner-held normalised fingerprint.
    const held = await customer(
      "  KUMON  ",
      "00000000-0000-4000-8000-000000000001",
    );
    const retail = await customer(
      "Retail",
      "00000000-0000-4000-8000-000000000002",
    );
    await invitation(held);
    await invitation(retail);
    const page = await confirmedOutreach({ limit: 1 });
    expect(page.customers).toEqual([]);
    expect(page.excluded_businesses).toBe(1);
    expect(page.next_after).toBe(held.id);
    const next = await confirmedOutreach({ limit: 1, after: page.next_after });
    expect(next.customers.map((c) => c.customer_id)).toEqual([retail.id]);
    expect(next.next_after).toBeNull();
  });
  it("MCP scope checks precede queries; the authorized read needs no mutation-command storage", async () => {
    const c = await customer();
    await invitation(c);
    await expect(
      callOperationTool(
        "list_confirmed_outreach",
        {},
        { ...actor, scopes: ["gyvft:requests:read", "gyvft:options:write"] },
      ),
    ).rejects.toThrow(/Reconnect GYVFT/);
    const before =
      await sql`SELECT (SELECT count(*) FROM gyvft_customer_mail) AS mails,(SELECT count(*) FROM gyvft_customer_events) AS events,(SELECT count(*) FROM gyvft_customer_accounts) AS accounts`;
    const result = await callOperationTool(
      "list_confirmed_outreach",
      {},
      actor,
    );
    expect(result.customers).toHaveLength(1);
    expect(
      await sql`SELECT (SELECT count(*) FROM gyvft_customer_mail) AS mails,(SELECT count(*) FROM gyvft_customer_events) AS events,(SELECT count(*) FROM gyvft_customer_accounts) AS accounts`,
    ).toEqual(before);
    expect(
      (await sql`SELECT to_regclass('gyvft_agent_commands') AS table_name`)[0]
        .table_name,
    ).toBeNull();
  });
  it("rejects unsupported input rather than accepting a customer list as alleged evidence", async () => {
    await expect(
      confirmedOutreach({ customers: [randomUUID()] }),
    ).rejects.toThrow();
    await expect(confirmedOutreach({ limit: 51 })).rejects.toThrow();
    await expect(confirmedOutreach({ after: "invalid" })).rejects.toThrow();
  });
});

it("advertises an Operations-scoped read and classifies the existing panel operation as read-only", () => {
  const tool = operationTools.find(
    (t) => t.name === "list_confirmed_outreach",
  )!;
  expect(tool.securitySchemes).toEqual([
    { type: "oauth2", scopes: ["gyvft:operations:read"] },
  ]);
  expect(tool.annotations).toMatchObject({
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  });
  expect(operationsPolicy("requests", "confirmed_outreach")).toEqual({
    owner: false,
    write: false,
  });
});

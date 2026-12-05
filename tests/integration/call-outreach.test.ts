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
const details = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
vi.mock("@/lib/customer/call-outreach-orders", () => ({
  callOrderDetails: details,
}));
import {
  customerCallOutreach,
  recordCustomerCall,
} from "@/lib/customer/call-outreach";
import { DAY } from "@/lib/customer/call-outreach-model";
import { hashCustomerPassword } from "@/lib/customer/password";
import { signInOperations } from "@/lib/operations/accounts";
import { opsCookie, type OperationsActor } from "@/lib/operations/model";
import { POST } from "@/app/api/operations/requests/route";
const uri = process.env.TEST_CALL_OUTREACH_DB_URL;
const schema = "call_outreach_" + randomUUID().replaceAll("-", "");
const actor: OperationsActor = {
  id: randomUUID(),
  kind: "user",
  username: "kalai",
  name: "Kalaivani",
  role: "operator",
};
const password = "Fictional call operator password";
describe.skipIf(!uri)("customer calling desk on disposable SQL", () => {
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
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261203000001_operations_access.sql",
        "utf8",
      ),
    );
    await sql`INSERT INTO gyvft_ops_users(id,username,name,role,password_hash) VALUES(${actor.id},'kalai','Kalaivani','operator',${await hashCustomerPassword(password)})`;
    vi.stubEnv("DATABASE_URL", uri!);
  });
  beforeEach(async () => {
    details.mockReset();
    details.mockResolvedValue({
      products: [{ title: "Dabara Tumbler", quantity: 1 }],
      order: null,
      truncated: false,
    });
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

  async function dueCustomer() {
    const c = await customer();
    const mail = await invitation(c);
    await sql`UPDATE gyvft_customer_mail SET accepted_at=${new Date(Date.now() - 5 * DAY)} WHERE id=${mail}`;
    return { ...c, mail };
  }
  function save(
    c: { id: string; mail: string },
    extra: Record<string, unknown> = {},
  ) {
    return {
      account_id: c.id,
      template: "initial_followup",
      basis: c.mail,
      outcome: "no_answer",
      request_id: randomUUID(),
      confirm: true,
      ...extra,
    };
  }
  it("keeps a new invitation unavailable until four days and ignores old-recipient evidence", async () => {
    const c = await customer();
    const mail = await invitation(c);
    let r = await customerCallOutreach(
      { account_id: c.id, template: "initial_followup" },
      actor,
    );
    expect(r.eligible).toBe(false);
    expect(r.script).toBe("");
    expect(r.dueAt).toBeTruthy();
    expect(details).not.toHaveBeenCalled();
    await sql`UPDATE gyvft_customer_mail SET accepted_at=${new Date(Date.now() - 5 * DAY)},recipient='typo@example.test' WHERE id=${mail}`;
    r = await customerCallOutreach(
      { account_id: c.id, template: "initial_followup" },
      actor,
    );
    expect(r.eligible).toBe(false);
    expect(r.reason).toContain("No confirmed invitation");
  });
  it("uses the first confirmed invitation, not a later resend, and does not assert WhatsApp without a mark", async () => {
    const c = await dueCustomer();
    await invitation(c);
    const r = await customerCallOutreach(
      { account_id: c.id, template: "initial_followup" },
      actor,
    );
    expect(r.eligible).toBe(true);
    expect(r.basis).toBe(c.mail);
    expect(r.script).toContain("Kalaivani");
    expect(r.script).toContain("Dabara Tumbler");
    expect(r.script).not.toContain("WhatsApp");
    await whatsapp(c);
    expect(
      (
        await customerCallOutreach(
          { account_id: c.id, template: "initial_followup" },
          actor,
        )
      ).script,
    ).toContain("WhatsApp");
  });
  it("records the authenticated operator, retains call history and makes exact retries safe", async () => {
    const c = await dueCustomer(),
      input = save(c);
    const first = await recordCustomerCall(input, actor),
      again = await recordCustomerCall(input, actor);
    expect(again).toMatchObject({
      recordedAt: first.recordedAt,
      replayed: true,
    });
    const r = await customerCallOutreach(
      { account_id: c.id, template: "initial_followup" },
      actor,
    );
    expect(r.history).toHaveLength(1);
    expect(r.history[0]).toMatchObject({
      operator: "Kalaivani",
      outcome: "no_answer",
      basis: c.mail,
    });
    await expect(
      recordCustomerCall({ ...input, outcome: "call_back" }, actor),
    ).rejects.toThrow(/another action/);
    await expect(
      recordCustomerCall({ ...input, operator_name: "Owner" }, actor),
    ).rejects.toThrow();
  });
  it("rejects a forged email basis or a follow-up that is not due", async () => {
    const c = await dueCustomer();
    await expect(
      recordCustomerCall(save(c, { basis: randomUUID() }), actor),
    ).rejects.toThrow(/invitation changed/);
    await sql`UPDATE gyvft_customer_mail SET accepted_at=now() WHERE id=${c.mail}`;
    await expect(recordCustomerCall(save(c), actor)).rejects.toThrow(/not due/);
  });
  it("shows a real empty-delivery result and propagates integration errors separately", async () => {
    const c = await customer();
    const r = await customerCallOutreach(
      { account_id: c.id, template: "order_feedback" },
      actor,
    );
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("No recent orders delivered 1–7 days ago.");
    details.mockRejectedValueOnce(Error("Aarla down"));
    await expect(
      customerCallOutreach(
        { account_id: c.id, template: "order_feedback" },
        actor,
      ),
    ).rejects.toThrow("Aarla down");
  });
  it("rechecks feedback order/window before save; retries survive later expiry", async () => {
    const c = await customer();
    const order = {
      id: "gid://shopify/Order/123",
      name: "#123",
      deliveredAt: new Date(Date.now() - 2 * DAY).toISOString(),
    };
    details.mockResolvedValue({
      products: [{ title: "Memorable gift", quantity: 1 }],
      order,
      truncated: false,
    });
    const input = save(
      { ...c, mail: order.id },
      { template: "order_feedback", outcome: "positive_feedback" },
    );
    await expect(
      recordCustomerCall({ ...input, basis: "gid://shopify/Order/456" }, actor),
    ).rejects.toThrow(/recent order changed/);
    const result = await recordCustomerCall(input, actor);
    details.mockResolvedValue({ products: [], order: null, truncated: false });
    expect(await recordCustomerCall(input, actor)).toMatchObject({
      recordedAt: result.recordedAt,
      replayed: true,
    });
    await expect(
      recordCustomerCall({ ...input, request_id: randomUUID() }, actor),
    ).rejects.toThrow(/outside/);
  });
  it("Kalai can open and record via her individual session without the shared secret", async () => {
    const c = await dueCustomer();
    const session = await signInOperations("kalai", password);
    const req = (body: unknown, token = session.token) =>
      new Request("http://localhost/api/operations/requests", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
          ...(token ? { cookie: opsCookie + "=" + token } : {}),
        },
        body: JSON.stringify(body),
      });
    const read = await POST(
      req({
        op: "customer_outreach",
        account_id: c.id,
        template: "initial_followup",
      }),
    );
    expect(read.status).toBe(200);
    expect((await read.json()).outreach.eligible).toBe(true);
    expect(
      (
        await POST(
          req(
            {
              op: "customer_outreach",
              account_id: c.id,
              template: "initial_followup",
            },
            "",
          ),
        )
      ).status,
    ).toBe(401);
    const recorded = await POST(
      req({ op: "record_customer_outreach", ...save(c) }),
    );
    expect(recorded.status).toBe(200);
    const [audit] =
      await sql`SELECT actor_username,outcome FROM gyvft_ops_audit WHERE operation='record_customer_outreach' ORDER BY created_at DESC LIMIT 1`;
    expect(audit).toMatchObject({
      actor_username: "kalai",
      outcome: "completed",
    });
    const r = await customerCallOutreach(
      { account_id: c.id, template: "initial_followup" },
      actor,
    );
    expect(r.history[0].operator).toBe("Kalaivani");
  });
  it("blocks a customer identity change during the native feedback lookup", async () => {
    const c = await customer();
    details.mockImplementationOnce(async () => {
      await sql`UPDATE gyvft_customer_accounts SET email='changed@example.test' WHERE id=${c.id}`;
      return {
        products: [],
        order: {
          id: "gid://shopify/Order/123",
          name: "#123",
          deliveredAt: new Date(Date.now() - 2 * DAY).toISOString(),
        },
        truncated: false,
      };
    });
    await expect(
      recordCustomerCall(
        save(
          { ...c, mail: "gid://shopify/Order/123" },
          { template: "order_feedback", outcome: "positive_feedback" },
        ),
        actor,
      ),
    ).rejects.toThrow(/Customer or delivery details changed/);
  });
});

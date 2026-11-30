import postgres, { type Sql } from "postgres";
import { readFileSync } from "node:fs";
import { randomUUID, createHmac } from "node:crypto";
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
const state = vi.hoisted(() => ({
  fetch: vi.fn(),
  migrate: vi.fn(),
  calls: [] as { method: string; path: string; body: unknown }[],
  hook: null as null | {
    id: string;
    endpoint: string;
    events: string[];
    status: string;
    signing_secret: string;
  },
  failCreate: false,
}));
vi.mock("@/lib/database/client", () => ({ getSql: () => sql }));
vi.mock("@/lib/database/migrations", () => ({
  runPendingMigrations: state.migrate,
}));
import {
  connectEmailReports,
  checkEmailReports,
  emailReportSettingsStatus,
  emailReportSigningSecret,
  emailReportingEndpoint,
  emailReportEvents,
} from "@/lib/customer/email-report-settings";
import { POST as webhook } from "@/app/api/webhooks/resend/route";
import {
  trackedEmailLinks,
  emailTrackingDestination,
  decodeEmailTrackingToken,
  recordEmailSignal,
} from "@/lib/customer/email-tracking";
const uri = process.env.TEST_EMAIL_REPORTS_DB_URL,
  schema = "email_reports_" + randomUUID().replaceAll("-", "");
const apiKey = "re_fictional_management_key",
  id = randomUUID(),
  signing =
    "whsec_" + Buffer.from("fictional-webhook-signing-key").toString("base64");
describe.skipIf(!uri)("Operations-managed email reports", () => {
  beforeAll(async () => {
    const u = new URL(uri!);
    if (
      u.hostname !== "127.0.0.1" ||
      u.port !== "55447" ||
      u.pathname !== "/gyvft_gallery_test"
    )
      throw Error("Dedicated local email reporting fixture only");
    sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
    await sql.unsafe(`CREATE SCHEMA ${schema}`);
    await sql.unsafe(`SET search_path TO ${schema}`);
    await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END $$;
  CREATE TABLE gyvft_customer_accounts(id uuid PRIMARY KEY,email text,is_active boolean DEFAULT true);
  CREATE TABLE gyvft_customer_setup_emails(id uuid PRIMARY KEY,account_id uuid,token_ciphertext text);
  `);
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261130000001_customer_onboarding.sql",
        "utf8",
      ),
    );
    await sql`INSERT INTO gyvft_customer_accounts(id,email) VALUES(${id},'fixture@example.test')`;
    state.migrate.mockImplementation(async (_sql, _progress, scope) => {
      expect(scope).toBe("email-reports");
      await sql.unsafe(
        readFileSync(
          "supabase/migrations/20261130000002_email_report_settings.sql",
          "utf8",
        ),
      );
      return ["20261130000002_email_report_settings.sql"];
    });
    vi.stubEnv("SETUP_SECRET", "fictional-local-email-reporting-secret");
    vi.stubEnv("RESEND_API_KEY", apiKey);
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://www.gyvft.com");
    vi.stubGlobal("fetch", state.fetch);
  });
  beforeEach(() => {
    state.calls = [];
    state.fetch.mockReset().mockImplementation(async (input, init = {}) => {
      const u = new URL(String(input));
      expect(u.origin).toBe("https://api.resend.com");
      const method = init.method || "GET",
        body = init.body ? JSON.parse(init.body) : null;
      state.calls.push({ method, path: u.pathname, body });
      if (init.headers.Authorization === "Bearer re_fictional_send_only")
        return Response.json(
          { message: "private credential must never be exposed" },
          { status: 403 },
        );
      if (method === "GET" && u.pathname === "/webhooks")
        return Response.json({
          data: state.hook ? [state.hook] : [],
          has_more: false,
        });
      if (method === "POST") {
        expect(u.pathname).toBe("/webhooks");
        expect(body.endpoint).toBe(emailReportingEndpoint);
        state.hook = {
          id: "fixture-hook",
          endpoint: body.endpoint,
          events: body.events,
          status: "enabled",
          signing_secret: signing,
        };
        if (state.failCreate) {
          state.failCreate = false;
          throw Error("fixture connection lost after provider created hook");
        }
        return Response.json({ id: state.hook!.id });
      }
      if (method === "PATCH") {
        state.hook = { ...state.hook!, ...body };
        return Response.json({ id: state.hook!.id });
      }
      if (
        method === "GET" &&
        state.hook &&
        u.pathname === "/webhooks/" + state.hook.id
      )
        return Response.json(state.hook);
      throw Error("Unexpected fixture request");
    });
  });
  afterAll(async () => {
    if (sql) {
      await sql.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await sql.end();
    }
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("reads status without provider writes and refuses storage activation without explicit approval", async () => {
    const status = await emailReportSettingsStatus();
    expect(status.storageInstalled).toBe(false);
    expect(state.calls).toHaveLength(0);
    await expect(
      connectEmailReports({ request_id: randomUUID(), expected_version: 0 }),
    ).rejects.toThrow("Approve");
    expect(state.migrate).not.toHaveBeenCalled();
  });
  it("activates only approved private storage, registers the callback and encrypts its secrets", async () => {
    const before = JSON.stringify(
      await sql`SELECT * FROM gyvft_customer_accounts`,
    );
    const result = await connectEmailReports({
      request_id: randomUUID(),
      expected_version: 0,
      approve_storage: true,
    });
    expect(result.settings.connected).toBe(true);
    expect(result.settings.busy).toBe(false);
    expect(state.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(state.migrate).toHaveBeenCalledExactlyOnceWith(
      sql,
      undefined,
      "email-reports",
    );
    const [row] = await sql`SELECT * FROM gyvft_email_report_settings`;
    expect(row.payload).not.toContain(apiKey);
    expect(row.payload).not.toContain(signing);
    expect(JSON.stringify(result)).not.toContain(apiKey);
    expect(JSON.stringify(result)).not.toContain(signing);
    expect(await emailReportSigningSecret()).toBe(signing);
    expect(
      JSON.stringify(await sql`SELECT * FROM gyvft_customer_accounts`),
    ).toBe(before);
  });
  it("reuses a matching callback on reconnect and rejects stale version changes", async () => {
    const version = (await emailReportSettingsStatus()).version;
    await connectEmailReports({
      request_id: randomUUID(),
      expected_version: version,
    });
    expect(state.calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await expect(
      connectEmailReports({
        request_id: randomUUID(),
        expected_version: version,
      }),
    ).rejects.toThrow("changed");
  });
  it("repairs only the matching callback without changing a different application", async () => {
    state.hook!.status = "disabled";
    state.hook!.events = ["email.sent"];
    const status = await checkEmailReports();
    expect(status.settings.connected).toBe(false);
    await connectEmailReports({
      request_id: randomUUID(),
      expected_version: status.settings.version,
    });
    expect(state.hook!.events).toEqual(
      expect.arrayContaining([...emailReportEvents]),
    );
    expect(state.calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
    expect(state.calls.every((c) => c.method !== "DELETE")).toBe(true);
  });
  it("explains insufficient key permissions and keeps private provider details out of errors", async () => {
    const version = (await emailReportSettingsStatus()).version;
    await expect(
      connectEmailReports({
        request_id: randomUUID(),
        expected_version: version,
        api_key: "re_fictional_send_only",
      }),
    ).rejects.toThrow("Full access");
    expect((await emailReportSettingsStatus()).busy).toBe(false);
    expect(state.calls.every((c) => c.method === "GET")).toBe(true);
  });
  it("recovers an uncertain create by looking up the callback instead of creating a second one", async () => {
    state.hook = null;
    state.failCreate = true;
    const input = {
      request_id: randomUUID(),
      expected_version: (await emailReportSettingsStatus()).version,
    };
    await expect(connectEmailReports(input)).rejects.toThrow(
      "could not confirm",
    );
    expect(state.hook).not.toBe(null);
    await connectEmailReports(input);
    expect(state.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
  it("verifies native delivery events using the saved signing secret without an environment change", async () => {
    await sql`INSERT INTO gyvft_customer_mail(id,account_id,recipient,kind,subject) VALUES(${id},${id},'fixture@example.test','gyvft-welcome','Fixture welcome')`;
    const body = JSON.stringify({
      type: "email.delivered",
      created_at: new Date().toISOString(),
      data: {
        email_id: "fixture-provider-id",
        to: ["fixture@example.test"],
        tags: { gyvft_mail: id },
      },
    });
    const ts = String(Math.floor(Date.now() / 1000)),
      msg = "msg_local_report";
    const sig = createHmac("sha256", Buffer.from(signing.slice(6), "base64"))
      .update(msg + "." + ts + "." + body)
      .digest("base64");
    const response = await webhook(
      new Request("https://www.gyvft.com/api/webhooks/resend", {
        method: "POST",
        headers: {
          "svix-id": msg,
          "svix-timestamp": ts,
          "svix-signature": "v1," + sig,
        },
        body,
      }),
    );
    expect(response.status).toBe(200);
    expect(
      (
        await sql`SELECT delivered_at FROM gyvft_customer_mail WHERE id=${id}`
      )[0].delivered_at,
    ).not.toBe(null);
    expect((await emailReportSettingsStatus()).lastEvent).not.toBe(null);
  });
  it("records first-party estimates without DNS changes and resolves only server-owned destinations", async () => {
    const links = trackedEmailLinks(id, "/account", "https://www.gyvft.com")!;
    expect(links.click).not.toContain("fixture@example.test");
    expect(
      decodeEmailTrackingToken(new URL(links.open).pathname.split("/").at(-1)!),
    ).toEqual({ id, kind: "open" });
    await recordEmailSignal(id, "open");
    await recordEmailSignal(id, "click");
    expect(await emailTrackingDestination(id)).toBe("/account");
    const [mail] =
      await sql`SELECT opened_at,clicked_at FROM gyvft_customer_mail WHERE id=${id}`;
    expect(mail.opened_at).not.toBe(null);
    expect(mail.clicked_at).not.toBe(null);
  });
});

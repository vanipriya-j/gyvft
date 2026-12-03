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
vi.mock("@/lib/database/migrations", () => ({
  runPendingMigrations: vi.fn(async () => {
    await sql.unsafe(
      readFileSync(
        "supabase/migrations/20261203000001_operations_access.sql",
        "utf8",
      ),
    );
    return ["20261203000001_operations_access.sql"];
  }),
}));
import {
  bootstrapOperations,
  activateOperations,
  signInOperations,
  createOperationsUser,
  resetOperationsUser,
  setOperationsUserActive,
  operationsActivity,
  signOutOperations,
} from "@/lib/operations/accounts";
import {
  operationsIdentity,
  operationsAccessReady,
} from "@/lib/operations/session";
import { operationsHandler } from "@/lib/operations/access";
import { operationAuditData, operationsPolicy } from "@/lib/operations/policy";
import { opsCookie } from "@/lib/operations/model";
import {
  POST as authPost,
  GET as authGet,
} from "@/app/api/operations/auth/route";
import { POST as teamPost } from "@/app/api/operations/team/route";
const uri = process.env.TEST_OPERATIONS_ACCESS_DB_URL;
const schema = "ops_access_" + randomUUID().replaceAll("-", "");
const password = "A private office password 2026";
const input = {
  username: "owner-fixture",
  name: "Owner fixture",
  password,
  staff: [
    { username: "first-fixture", name: "First fixture" },
    { username: "second-fixture", name: "Second fixture" },
  ],
};
const req = (
  body: unknown = {},
  token?: string,
  secret?: string,
  origin = "http://localhost",
) =>
  new Request("http://localhost/api/operations/rewards", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin,
      ...(token ? { cookie: opsCookie + "=" + token } : {}),
      ...(secret ? { "x-setup-secret": secret } : {}),
    },
    body: JSON.stringify(body),
  });
const rawToken = (url: string) =>
  new URLSearchParams(new URL(url).hash.slice(1)).get("token")!;
describe.skipIf(!uri)(
  "individual Operations access on a disposable database",
  () => {
    beforeAll(async () => {
      const u = new URL(uri!);
      if (
        !["127.0.0.1", "localhost"].includes(u.hostname) ||
        u.pathname != "/gyvft_gallery_test"
      )
        throw Error("Requires dedicated localhost fixture");
      sql = postgres(uri!, {
        max: 1,
        prepare: false,
        onnotice() {},
        connection: { search_path: schema },
      });
      await sql.unsafe(`CREATE SCHEMA ${schema}`);
      await sql.unsafe(`SET search_path TO ${schema}`);
      await sql.unsafe(
        "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
      );
      await sql.unsafe(
        readFileSync(
          "supabase/migrations/20261203000001_operations_access.sql",
          "utf8",
        ),
      );
      vi.stubEnv("DATABASE_URL", uri!);
      vi.stubEnv("SETUP_SECRET", "local-ops-recovery-only");
    });
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_ops_audit,gyvft_ops_sessions,gyvft_ops_tokens,gyvft_ops_users CASCADE",
      );
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    it("offers recovery after storage-only setup and bootstraps only through the confirmed owner-secret endpoint", async () => {
      const before = await authGet(
        new Request("http://localhost/api/operations/auth"),
      );
      expect(await before.json()).toMatchObject({
        installed: true,
        needsOwnerSetup: true,
        actor: null,
      });
      const body = { op: "bootstrap", ...input, confirm: true };
      expect((await teamPost(req(body))).status).toBe(401);
      expect(
        (
          await teamPost(
            req(
              body,
              undefined,
              "local-ops-recovery-only",
              "https://foreign.test",
            ),
          )
        ).status,
      ).toBe(403);
      const result = await teamPost(
        req(body, undefined, "local-ops-recovery-only"),
      );
      expect(result.status).toBe(200);
      expect(result.headers.get("set-cookie")).toContain("HttpOnly");
      const content = await result.json();
      expect(content.actor.role).toBe("owner");
      expect(content.prepared).toHaveLength(2);
      expect(
        (await authGet(new Request("http://localhost/api/operations/auth")))
          .status,
      ).toBe(200);
      expect(
        (await sql`SELECT count(*)::int n FROM gyvft_ops_users`)[0].n,
      ).toBe(3);
    });
    it("creates a named owner and two independent passwordless staff accounts without touching customers", async () => {
      const b = await bootstrapOperations(input);
      expect(b.actor).toMatchObject({
        username: input.username,
        role: "owner",
      });
      expect(b.prepared).toHaveLength(2);
      const users = await sql`SELECT * FROM gyvft_ops_users ORDER BY username`;
      expect(
        users
          .filter((u) => u.role === "operator")
          .every((u) => u.password_hash === null),
      ).toBe(true);
      expect(
        users.find((u) => u.role === "owner")!.password_hash,
      ).not.toContain(password);
      const tokens = await sql`SELECT token_hash FROM gyvft_ops_tokens`;
      expect(tokens.every((t) => /^[a-f0-9]{64}$/.test(t.token_hash))).toBe(
        true,
      );
      expect(
        tokens.some((t) =>
          b.prepared.some((p) => p.setupUrl.includes(t.token_hash)),
        ),
      ).toBe(false);
      expect(await operationsIdentity(req({}, b.token))).toMatchObject({
        id: b.actor.id,
        username: input.username,
      });
      await expect(bootstrapOperations(input)).rejects.toThrow(
        "already enabled",
      );
      expect(
        (await sql`SELECT count(*)::int n FROM gyvft_ops_users`)[0].n,
      ).toBe(3);
    });
    it("consumes each setup token once, creates a separate staff session and rejects customer cookies", async () => {
      const b = await bootstrapOperations(input),
        url = b.prepared[0].setupUrl;
      const s = await activateOperations(rawToken(url), password);
      expect(s.actor).toMatchObject({
        username: "first-fixture",
        role: "operator",
      });
      expect(await operationsIdentity(req({}, s.token))).toMatchObject({
        id: s.actor.id,
      });
      expect(
        await operationsIdentity(
          new Request("http://localhost", {
            headers: { cookie: "gyvft_customer_session=" + s.token },
          }),
        ),
      ).toBeNull();
      await expect(activateOperations(rawToken(url), password)).rejects.toThrow(
        "invalid or expired",
      );
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_ops_sessions WHERE user_id=${s.actor.id}`
        )[0].n,
      ).toBe(1);
    });
    it("attributes mutation actor from the session and records the actual target/result without secrets or body text", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        ),
        target = randomUUID();
      const handler = vi.fn(async () =>
        Response.json({ ok: true, result: { points: 25, account_id: target } }),
      );
      const response = await operationsHandler(
        "rewards",
        handler,
      )(
        req(
          {
            op: "adjustment_apply",
            input: {
              accountId: target,
              points: 25,
              reason: "Private customer content",
            },
            actor: { name: "Forged owner" },
            password,
            token: "SECRET_TOKEN",
          },
          s.token,
        ),
      );
      expect(response.status).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
      const [a] =
        await sql`SELECT * FROM gyvft_ops_audit WHERE id=${response.headers.get("x-operations-audit-id")}`;
      expect(a).toMatchObject({
        user_id: s.actor.id,
        actor_name: "First fixture",
        actor_username: "first-fixture",
        operation: "adjustment_apply",
        outcome: "completed",
      });
      expect(a.targets).toMatchObject({
        accountId: target,
        account_id: target,
      });
      expect(a.summary.points).toBe(25);
      expect(JSON.stringify(a)).not.toMatch(
        /SECRET_TOKEN|Forged owner|Private customer content|private office password/,
      );
    });
    it("rejects staff user-management, security configuration and global allocation even with a forged role or shared header", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      for (const [area, op] of [
        ["team", "create"],
        ["rewards", "settings"],
        ["rewards", "apply"],
        ["campaigns", "schedule"],
        ["requests", "mcp_enabled"],
        ["requests", "upi_settings"],
        ["requests", "shipping_settings_save"],
        ["intake", "merge_apply"],
      ]) {
        const fn = vi.fn(async () => Response.json({ ok: true }));
        const r = await operationsHandler(
          area,
          fn,
        )(req({ op, role: "owner" }, s.token, "local-ops-recovery-only"));
        expect(r.status).toBe(403);
        expect(fn).not.toHaveBeenCalled();
      }
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_ops_audit WHERE user_id=${s.actor.id} AND outcome='rejected'`
        )[0].n,
      ).toBe(8);
    });
    it("allows daily staff work, and protects signed-in mutations from foreign or missing origins", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      for (const [area, op] of [
        ["requests", "payment"],
        ["requests", "publish_option_draft"],
        ["requests", "whatsapp_mark_sent"],
        ["rewards", "zero_apply"],
        ["rewards", "order_review_apply"],
        ["intake", "send_setup_email"],
      ])
        expect(
          (
            await operationsHandler(area, async () =>
              Response.json({ ok: true }),
            )(req({ op }, s.token))
          ).status,
        ).toBe(200);
      const fn = vi.fn(async () => Response.json({ ok: true }));
      expect(
        (
          await operationsHandler(
            "requests",
            fn,
          )(req({ op: "payment" }, s.token, undefined, "https://foreign.test"))
        ).status,
      ).toBe(403);
      const noOrigin = req({ op: "payment" }, s.token);
      noOrigin.headers.delete("origin");
      expect((await operationsHandler("requests", fn)(noOrigin)).status).toBe(
        403,
      );
      expect(fn).not.toHaveBeenCalled();
    });
    it("revokes all old sessions and links on reset and disable, and never disables the last owner", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      const reset = await resetOperationsUser(s.actor.id!);
      expect(await operationsIdentity(req({}, s.token))).toBeNull();
      await expect(
        signInOperations(s.actor.username, password),
      ).rejects.toThrow("could not be verified");
      await expect(
        activateOperations(rawToken(b.prepared[0].setupUrl), password),
      ).rejects.toThrow();
      const fresh = await activateOperations(
        rawToken(reset.setupUrl),
        password,
      );
      await setOperationsUserActive(fresh.actor.id!, false);
      expect(await operationsIdentity(req({}, fresh.token))).toBeNull();
      await expect(setOperationsUserActive(b.actor.id!, false)).rejects.toThrow(
        "at least one active owner",
      );
      expect(await operationsIdentity(req({}, b.token))).toMatchObject({
        role: "owner",
      });
    });
    it("expires sessions and tokens and checks the current account role, not stale session claims", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      await sql`UPDATE gyvft_ops_sessions SET expires_at=now()-interval '1 second' WHERE user_id=${s.actor.id}`;
      expect(await operationsIdentity(req({}, s.token))).toBeNull();
      await sql`UPDATE gyvft_ops_tokens SET expires_at=now()-interval '1 second' WHERE user_id=${b.prepared[1].id}`;
      await expect(
        activateOperations(rawToken(b.prepared[1].setupUrl), password),
      ).rejects.toThrow("expired");
      await sql`UPDATE gyvft_ops_users SET role='operator' WHERE id=${b.actor.id}`;
      expect(await operationsIdentity(req({}, b.token))).toMatchObject({
        role: "operator",
      });
    });
    it("keeps denied credentials generic, limits repeated account guesses and logs them as unverified attempts", async () => {
      const b = await bootstrapOperations(input);
      await activateOperations(rawToken(b.prepared[0].setupUrl), password);
      for (let n = 0; n < 5; n++)
        await expect(
          signInOperations("first-fixture", "incorrect password"),
        ).rejects.toThrow("could not be verified");
      await expect(signInOperations("first-fixture", password)).rejects.toThrow(
        "could not be verified",
      );
      const attempts =
        await sql`SELECT actor_type,actor_username FROM gyvft_ops_audit WHERE area='auth' AND outcome='rejected'`;
      expect(
        attempts.every(
          (a) =>
            a.actor_type === "anonymous" && a.actor_username === "unverified",
        ),
      ).toBe(true);
      expect(
        (
          await sql`SELECT count(*)::int n FROM gyvft_ops_sessions WHERE user_id=${b.prepared[0].id}`
        )[0].n,
      ).toBe(1);
    });
    it("keeps recovery restricted and labelled, does not audit read-only reports, and filters activity by person/outcome", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      const before = (await sql`SELECT count(*)::int n FROM gyvft_ops_audit`)[0]
        .n;
      await operationsHandler("rewards", async () =>
        Response.json({ ok: true }),
      )(req({ op: "customers" }, s.token));
      expect(
        (await sql`SELECT count(*)::int n FROM gyvft_ops_audit`)[0].n,
      ).toBe(before);
      const fn = vi.fn(async () => Response.json({ ok: true }));
      expect(
        (
          await operationsHandler(
            "requests",
            fn,
          )(req({ op: "payment" }, undefined, "local-ops-recovery-only"))
        ).status,
      ).toBe(403);
      expect(fn).not.toHaveBeenCalled();
      await operationsHandler("team", async () => Response.json({ ok: true }))(
        req({ op: "reset" }, undefined, "local-ops-recovery-only"),
      );
      expect(
        (
          await sql`SELECT actor_type FROM gyvft_ops_audit WHERE operation='reset'`
        )[0].actor_type,
      ).toBe("recovery");
      const rows = await operationsActivity({
        userId: s.actor.id,
        page: 0,
        outcome: "completed",
      });
      expect(
        rows.every(
          (a) => a.user_id === s.actor.id && a.outcome === "completed",
        ),
      ).toBe(true);
    });
    it("starts a durable audit before work and refuses mutations if the audit insert fails", async () => {
      const b = await bootstrapOperations(input),
        s = await activateOperations(
          rawToken(b.prepared[0].setupUrl),
          password,
        );
      const thrown = await operationsHandler("requests", async () => {
        throw Error("Crash after provider call");
      })(req({ op: "payment" }, s.token));
      expect(thrown.status).toBe(503);
      expect(
        (
          await sql`SELECT outcome FROM gyvft_ops_audit WHERE operation='payment'`
        )[0].outcome,
      ).toBe("unconfirmed");
      await sql.unsafe(
        "CREATE FUNCTION fail_ops_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture audit failure'; END $$; CREATE TRIGGER fail_ops_audit_trigger BEFORE INSERT ON gyvft_ops_audit FOR EACH ROW EXECUTE FUNCTION fail_ops_audit()",
      );
      const fn = vi.fn(async () => Response.json({ ok: true }));
      expect(
        (await operationsHandler("requests", fn)(req({ op: "reply" }, s.token)))
          .status,
      ).toBe(503);
      expect(fn).not.toHaveBeenCalled();
      await sql.unsafe(
        "DROP TRIGGER fail_ops_audit_trigger ON gyvft_ops_audit; DROP FUNCTION fail_ops_audit()",
      );
    });
    it("sets HttpOnly staff cookies, rejects a missing CSRF origin, logs out and exposes no secrets", async () => {
      const b = await bootstrapOperations(input);
      await activateOperations(rawToken(b.prepared[0].setupUrl), password);
      const r = await authPost(
        req({ op: "login", username: "first-fixture", password }),
      );
      expect(r.status).toBe(200);
      expect(r.headers.get("set-cookie")).toContain("HttpOnly");
      expect(r.headers.get("set-cookie")).toContain("SameSite=lax");
      const body = await r.json();
      expect(JSON.stringify(body)).not.toMatch(
        /password_hash|token_hash|setupUrl/,
      );
      const token = r.headers
        .get("set-cookie")!
        .match(/gyvft_operations_session=([^;]+)/)![1];
      const get = await authGet(
        new Request("http://localhost/api/operations/auth", {
          headers: { cookie: opsCookie + "=" + token },
        }),
      );
      expect((await get.json()).actor.username).toBe("first-fixture");
      expect((await teamPost(req({ op: "status" }, token))).status).toBe(403);
      await signOutOperations(
        req({}, token),
        await operationsIdentity(req({}, token)),
      );
      expect(await operationsIdentity(req({}, token))).toBeNull();
      const no = req({ op: "login", username: "first-fixture", password });
      no.headers.delete("origin");
      expect((await authPost(no)).status).toBe(403);
    });
    it("does not overwrite or duplicate a teammate and blocks partial access storage", async () => {
      await bootstrapOperations(input);
      await expect(createOperationsUser(input.staff[0])).rejects.toThrow(
        "already exists",
      );
      await sql`ALTER TABLE gyvft_ops_audit RENAME TO hidden_ops_audit`;
      await expect(operationsAccessReady()).rejects.toThrow(
        "storage is incomplete",
      );
      await sql`ALTER TABLE hidden_ops_audit RENAME TO gyvft_ops_audit`;
    });
  },
);
describe("Operations permissions and audit redaction", () => {
  it("fails closed for new/unknown commands and accepts only safe metadata", () => {
    expect(operationsPolicy("requests", "brand_new_privilege")).toEqual({
      owner: true,
      write: true,
    });
    expect(operationsPolicy("rewards", "zero_apply")).toEqual({
      owner: false,
      write: true,
    });
    expect(
      operationAuditData({
        password: "SECRET",
        token: "SECRET",
        image: { data: "SECRET" },
        body: "PRIVATE",
        actor_name: "spoof",
        input: { points: 25, decision: "retail" },
        accountId: "bad-id",
      }),
    ).toEqual({ targets: {}, summary: { points: 25, decision: "retail" } });
  });
});

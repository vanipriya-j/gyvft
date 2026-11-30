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
const state = vi.hoisted(() => ({ shop: vi.fn() }));
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
vi.mock("@/lib/customer/shopify", () => ({ shopifyRequest: state.shop }));
import {
  previewPointAdjustment,
  applyPointAdjustment,
} from "@/lib/rewards/manual-adjustments";
import { reconcileEarnings, walletTotals } from "@/lib/rewards/store";
import { issueReward } from "@/lib/rewards/coupons";
import { POST } from "@/app/api/operations/rewards/route";
import { adjustmentInput } from "@/lib/rewards/adjustment-model";
import { migrationFiles } from "@/lib/database/migrations";
import {
  rewardAdjustmentsFile,
  rewardAdjustmentsChecksum,
} from "@/lib/database/reward-adjustments-activation";
const uri = process.env.TEST_OPERATIONS_REWARDS_DB_URL;
const schema = "point_edits_" + randomUUID().replaceAll("-", "");
const customer = "gid://shopify/Customer/1",
  other = "gid://shopify/Customer/2",
  order = "gid://shopify/Order/1";
const input = (points = 20) => ({
  requestId: randomUUID(),
  customerId: customer,
  points,
  reason: "Owner reviewed balance",
});
async function totals() {
  return walletTotals(sql, customer);
}
async function snapshot() {
  return JSON.stringify(
    await sql`SELECT (SELECT jsonb_agg(to_jsonb(t)) FROM gyvft_reward_lots t) lots,(SELECT jsonb_agg(to_jsonb(t)) FROM gyvft_reward_ledger t) ledger,(SELECT jsonb_agg(to_jsonb(t)) FROM gyvft_reward_adjustments t) edits,(SELECT jsonb_agg(to_jsonb(t)) FROM gyvft_reward_orders t) orders`,
  );
}
async function apply(points: number) {
  const i = input(points),
    p = await previewPointAdjustment(i);
  return applyPointAdjustment(i, p.token);
}
describe("manual adjustment contract", () => {
  it("uses only its reviewed additive migration scope", async () => {
    expect(await migrationFiles("reward-adjustments")).toEqual([
      rewardAdjustmentsFile,
    ]);
    expect(await migrationFiles("customer")).not.toContain(
      rewardAdjustmentsFile,
    );
    expect(
      createHash("sha256")
        .update(readFileSync("supabase/migrations/" + rewardAdjustmentsFile))
        .digest("hex"),
    ).toBe(rewardAdjustmentsChecksum);
  });
  it("requires bounded signed whole points and a meaningful reason", () => {
    for (const points of [0, 1.5, 1000001, -1000001])
      expect(adjustmentInput.safeParse(input(points)).success).toBe(false);
    expect(
      adjustmentInput.safeParse({ ...input(), reason: "short" }).success,
    ).toBe(false);
  });
});
describe.skipIf(!uri)("manual points in an isolated database", () => {
  beforeAll(async () => {
    const u = new URL(uri!);
    if (
      u.hostname !== "127.0.0.1" ||
      u.port !== "55447" ||
      u.pathname !== "/gyvft_gallery_test"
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
      rewardAdjustmentsFile,
    ])
      await sql.unsafe(readFileSync("supabase/migrations/" + f, "utf8"));
    vi.stubEnv("SETUP_SECRET", "local-point-edits-only");
    vi.stubEnv("DATABASE_URL", uri!);
  });
  beforeEach(async () => {
    await sql.unsafe(
      "TRUNCATE gyvft_customer_accounts,gyvft_reward_wallets,gyvft_reward_orders,gyvft_reward_lots,gyvft_reward_ledger,gyvft_reward_coupons,gyvft_reward_adjustments CASCADE",
    );
    const [a] =
      await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES('points@example.test','unchanged') RETURNING id`;
    await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id,verified_email,verified_at) VALUES(${customer},'points@example.test',${a.id},'points@example.test',now()),(${other},'other@example.test',NULL,NULL,NULL)`;
    await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES(${order},${customer},'points@example.test',now()-interval '30 days',now()-interval '30 days',now(),'d2c','fixture',500000,'original',false,true)`;
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    await sql`UPDATE gyvft_reward_settings SET enabled=true,last_sync_at=now()`;
    state.shop.mockReset();
  });
  afterAll(async () => {
    await sql?.end();
    vi.unstubAllEnvs();
  });
  it("previews additions and removals without changing any saved records", async () => {
    const before = await snapshot();
    expect(await previewPointAdjustment(input(50))).toMatchObject({
      before: 100,
      after: 150,
      reserved: 0,
    });
    expect(await previewPointAdjustment(input(-30))).toMatchObject({
      before: 100,
      after: 70,
    });
    expect(await snapshot()).toBe(before);
    expect(state.shop).not.toHaveBeenCalled();
  });
  it("credits redeemable points once, preserves identity and audits the reason", async () => {
    const i = input(50),
      p = await previewPointAdjustment(i);
    expect(await applyPointAdjustment(i, p.token)).toMatchObject({
      before: 100,
      after: 150,
      replayed: false,
    });
    expect(
      await applyPointAdjustment(i, "expired-or-missing-token"),
    ).toMatchObject({ after: 150, replayed: true });
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    expect((await totals()).available).toBe(150);
    expect(await sql`SELECT * FROM gyvft_reward_adjustments`).toHaveLength(1);
    expect(
      (
        await sql`SELECT detail FROM gyvft_reward_ledger WHERE kind='manual-add'`
      )[0].detail,
    ).toBe(i.reason);
    expect(
      (await sql`SELECT password_hash FROM gyvft_customer_accounts`)[0]
        .password_hash,
    ).toBe("unchanged");
    expect(
      await sql`SELECT * FROM gyvft_reward_orders WHERE id LIKE 'gid://shopify/Order/%'`,
    ).toHaveLength(1);
    expect(
      (
        await sql`SELECT * FROM gyvft_reward_orders WHERE id LIKE 'gyvft://points/%'`
      )[0],
    ).toMatchObject({ classification: "excluded", eligible_paise: "0" });
    expect(state.shop).not.toHaveBeenCalled();
  });
  it("rejects changed payloads, token tampering and cross-customer tokens", async () => {
    const i = input(),
      p = await previewPointAdjustment(i),
      before = await snapshot();
    await expect(
      applyPointAdjustment({ ...i, points: 25 }, p.token),
    ).rejects.toThrow(/preview/i);
    await expect(applyPointAdjustment(i, p.token + "a")).rejects.toThrow(
      /preview/i,
    );
    await expect(
      applyPointAdjustment({ ...i, customerId: other }, p.token),
    ).rejects.toThrow(/preview/i);
    expect(await snapshot()).toBe(before);
  });
  it("rejects a stale preview without disturbing a newer adjustment", async () => {
    const i = input(-20),
      p = await previewPointAdjustment(i);
    await apply(15);
    const before = await snapshot();
    await expect(applyPointAdjustment(i, p.token)).rejects.toThrow(
      /points changed/,
    );
    expect(await snapshot()).toBe(before);
  });
  it("serialises double submissions and rejects changed replay payloads", async () => {
    const i = input(),
      p = await previewPointAdjustment(i);
    const receipts = await Promise.all([
      applyPointAdjustment(i, p.token),
      applyPointAdjustment(i, p.token),
    ]);
    expect(receipts.filter((r) => r.replayed)).toHaveLength(1);
    expect((await totals()).available).toBe(120);
    await expect(
      applyPointAdjustment({ ...i, points: 25 }, p.token),
    ).rejects.toThrow(/different change/);
  });
  it("rejects an expired preview without saved changes", async () => {
    const i = input(),
      p = await previewPointAdjustment(i),
      before = await snapshot();
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(new Date(p.expiresAt).getTime() + 1);
    try {
      await expect(applyPointAdjustment(i, p.token)).rejects.toThrow(/expired/);
    } finally {
      clock.mockRestore();
    }
    expect(await snapshot()).toBe(before);
  });
  it("removes only unreserved points and leaves other wallets untouched", async () => {
    await sql`UPDATE gyvft_reward_lots SET held=80 WHERE order_id=${order}`;
    await expect(previewPointAdjustment(input(-21))).rejects.toThrow(
      /available/,
    );
    expect(await apply(-20)).toMatchObject({ after: 0 });
    expect(
      (
        await sql`SELECT spent,held,expired,removed FROM gyvft_reward_lots WHERE order_id=${order}`
      )[0],
    ).toMatchObject({ spent: 0, held: 80, expired: 0, removed: 20 });
    expect((await walletTotals(sql, other)).available).toBe(0);
  });
  it("releases unused removal counters on a refund without false debt", async () => {
    await apply(-80);
    await sql`UPDATE gyvft_reward_orders SET eligible_paise=100000,updated_at=now() WHERE id=${order}`;
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    expect(await totals()).toMatchObject({ available: 0, debt: 0 });
    expect(
      (
        await sql`SELECT removed FROM gyvft_reward_lots WHERE order_id=${order}`
      )[0].removed,
    ).toBe(80);
    expect(
      (
        await sql`SELECT points FROM gyvft_reward_ledger WHERE kind='manual-removal-release'`
      )[0].points,
    ).toBe(60);
    await sql`UPDATE gyvft_reward_orders SET eligible_paise=500000,updated_at=now() WHERE id=${order}`;
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    expect(await totals()).toMatchObject({ available: 20, debt: 0 });
    expect(
      (
        await sql`SELECT sum(points)::int net FROM gyvft_reward_ledger WHERE kind='manual-removal-release'`
      )[0].net,
    ).toBe(0);
  });
  it("preserves real spent debt and blocks credits from hiding it", async () => {
    await sql`UPDATE gyvft_reward_lots SET spent=60 WHERE order_id=${order}`;
    await apply(-20);
    await sql`UPDATE gyvft_reward_orders SET eligible_paise=100000,updated_at=now() WHERE id=${order}`;
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    expect((await totals()).debt).toBe(40);
    await expect(previewPointAdjustment(input(50))).rejects.toThrow(/debt/);
  });
  it("uses manual credits in reservations and never reserves removed points", async () => {
    await apply(50);
    await apply(-80);
    state.shop.mockRejectedValue(Error("Fixture offline"));
    // Provider uncertainty keeps the exact reservation; no live service is contacted.
    await issueReward(customer, "points", 60).catch(() => undefined);
    const lots =
      await sql`SELECT sum(held)::int held,sum(removed)::int removed FROM gyvft_reward_lots`;
    expect(lots[0]).toMatchObject({ held: 60, removed: 80 });
    expect(await totals()).toMatchObject({ available: 10, reserved: 60 });
    expect(
      await sql`SELECT * FROM gyvft_reward_allocations WHERE order_id LIKE 'gyvft://points/%'`,
    ).toHaveLength(1);
  });
  it("expires manual credits without reviving them on reconciliation", async () => {
    await apply(50);
    await sql`UPDATE gyvft_reward_lots SET expires_at=now()-interval '1 day' WHERE order_id LIKE 'gyvft://points/%'`;
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    await sql.begin((tx) => reconcileEarnings(tx as unknown as Sql, customer));
    expect((await totals()).available).toBe(100);
    expect(
      await sql`SELECT points FROM gyvft_reward_ledger WHERE kind='expiry'`,
    ).toHaveLength(1);
  });
  it("requires operator authentication and explicit confirmation", async () => {
    const request = (body: unknown, secret?: string) =>
      new Request("https://www.gyvft.com/api/operations/rewards", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(secret ? { "x-setup-secret": secret } : {}),
        },
        body: JSON.stringify(body),
      });
    expect(
      (await POST(request({ op: "adjustment_preview", input: input() })))
        .status,
    ).toBe(401);
    expect(
      (
        await POST(
          request(
            { op: "adjustment_apply", input: input(), token: "x".repeat(30) },
            "local-point-edits-only",
          ),
        )
      ).status,
    ).toBe(400);
  });
});

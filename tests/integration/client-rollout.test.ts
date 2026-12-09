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
import { ShopifyError } from "@/services/shopify/admin-auth";
import { native, order, ago } from "../fixtures/client-rollout";
import type { RolloutOrder } from "@/lib/rewards/client-rollout-source";
let sql: Sql;
const state = vi.hoisted(() => ({
  shop: vi.fn(),
  mail: vi.fn(),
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
  sendNotificationEmail: state.mail,
}));
import {
  beginClientRollout,
  scanClientRollout,
  processClientRollout,
  clientRolloutReport,
} from "@/lib/rewards/client-rollout";
import { refreshDeliveryHolds } from "@/lib/rewards/delivery-scan";
import {
  rewardWallet,
  walletTotals,
  reconcileEarnings,
} from "@/lib/rewards/store";
import { rewardSources } from "@/lib/rewards/explanation";
import { syncRewardOrders } from "@/lib/rewards/sync";
const uri = process.env.TEST_PILOT_DB_URL,
  schema = "rollout_" + randomUUID().replaceAll("-", "");
let contact = native(),
  orders: RolloutOrder[] = [];
describe.skipIf(!uri)(
  "bulk client import and confirmed delivery holds (dedicated local SQL)",
  () => {
    beforeAll(async () => {
      const u = new URL(uri!);
      if (
        !["localhost", "127.0.0.1"].includes(u.hostname) ||
        u.pathname !== "/gyvft_gallery_test"
      )
        throw Error("Dedicated localhost fixture required");
      sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
      await sql.unsafe(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}`);
      await sql.unsafe(
        "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
      );
      for (const f of [
        "20261112000000_customer_portal.sql",
        "20261114000001_customer_accounts.sql",
        "20261124000003_operations_intake.sql",
        "20261125000001_d2c_rewards.sql",
        "20261130000003_reward_adjustments.sql",
        "20261209000001_customer_rollout.sql",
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
      vi.stubEnv("DATABASE_URL", uri!);
    });
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_customer_accounts,gyvft_customer_profiles,gyvft_operations_intakes,gyvft_reward_wallets,gyvft_reward_orders,gyvft_reward_lots,gyvft_reward_imports,gyvft_reward_ledger,gyvft_reward_adjustments,gyvft_customer_rollout CASCADE",
      );
      await sql`UPDATE gyvft_reward_settings SET client_import_enabled=false,client_scan_cursor=NULL,client_scan_completed_at=NULL,enabled=false,revision=1,lease_until=NULL,sync_until=NULL,sync_cursor=NULL,sync_since=NULL,last_sync_at=NULL`;
      contact = native();
      orders = [order()];
      state.shop.mockReset();
      state.mail.mockReset();
      state.migrate.mockReset().mockResolvedValue([]);
      state.shop.mockImplementation(async (q: string) => {
        if (q.includes("query GYVFTRewardConnection"))
          return {
            shop: { currencyCode: "INR" },
            currentAppInstallation: {
              accessScopes: [
                "read_orders",
                "read_all_orders",
                "read_customers",
                "read_products",
                "write_discounts",
              ].map((handle) => ({ handle })),
            },
          };
        if (q.includes("query GYVFTClientContacts"))
          return {
            customers: {
              nodes: [contact],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          };
        if (q.includes("query GYVFTClientContact("))
          return { customer: contact };
        if (q.includes("query GYVFTClientOrders("))
          return {
            orders: {
              nodes: orders,
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          };
        if (q.includes("query GYVFTClientOrderNodes")) return { nodes: orders };
        throw Error("Unexpected fixture query");
      });
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    async function batch() {
      await beginClientRollout({});
      await scanClientRollout(null);
      return processClientRollout(20000);
    }
    it("imports all ordinary orders without approval, records nonzero pending, and replays without duplicates or emails", async () => {
      const r = await batch();
      expect(r.counts).toMatchObject({
        total: 1,
        imported: 1,
        errors: 0,
        pending: 22,
        available: 0,
      });
      expect(state.migrate).toHaveBeenCalledWith(
        sql,
        undefined,
        "customer-rollout",
      );
      const [a] =
        await sql`SELECT id,password_hash FROM gyvft_customer_accounts`;
      expect(a.password_hash).toMatch(/^scrypt\$/);
      const before =
        await sql`SELECT count(*)::int AS n FROM gyvft_reward_ledger`;
      await processClientRollout(20000);
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_reward_ledger`)[0].n,
      ).toBe(before[0].n);
      expect((await sql`SELECT id FROM gyvft_customer_accounts`)[0].id).toBe(
        a.id,
      );
      expect(state.mail).not.toHaveBeenCalled();
      const wallet = await rewardWallet(contact.id);
      expect(wallet.pending).toBe(22);
      const source = await rewardSources(sql, contact.id);
      expect(source.entries[0]).toMatchObject({
        pending: 22,
        earned: 0,
        status: "Awaiting delivery confirmation",
        availableAt: null,
        expiresAt: null,
        eligiblePaise: 110000,
      });
    });
    it("keeps old fulfilled purchases pending until delivery proof, then releases only after fourteen full days", async () => {
      await batch();
      orders[0].fulfillments[0].deliveredAt = ago(13);
      await sql`UPDATE gyvft_reward_orders SET delivery_checked_at=NULL`;
      await refreshDeliveryHolds();
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 0,
      });
      expect((await rewardWallet(contact.id)).pending).toBe(22);
      orders[0].fulfillments[0].deliveredAt = ago(14);
      await sql`UPDATE gyvft_reward_orders SET delivery_checked_at=NULL`;
      await refreshDeliveryHolds();
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 22,
      });
      await refreshDeliveryHolds();
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 22,
      });
    });
    it("keeps no-email buyers as flagged native contacts with pending points and no fabricated login", async () => {
      contact.defaultEmailAddress = null;
      orders[0].customer!.defaultEmailAddress = null;
      await batch();
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_customer_accounts`)[0]
          .n,
      ).toBe(0);
      expect((await rewardWallet(contact.id)).pending).toBe(22);
      const report = await clientRolloutReport("contacts");
      expect(report.rows[0]).toMatchObject({
        email: "",
        flags: ["missing_email", "missing_phone"],
        state: "imported",
      });
    });
    it("separates large business accounts without creating an empty rewards account", async () => {
      contact.amountSpent.amount = "50000.00";
      const r = await batch();
      expect(r.counts).toMatchObject({ held: 1, imported: 0 });
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_reward_wallets`)[0].n,
      ).toBe(0);
      expect((await clientRolloutReport("held")).rows[0].flags).toContain(
        "large_total_hold",
      );
    });
    it("reuses the existing login and preserves an audited manual deduction and legacy credits", async () => {
      orders[0].fulfillments[0].deliveredAt = ago(30);
      await batch();
      const [a] =
        await sql`SELECT id,password_hash FROM gyvft_customer_accounts`;
      await sql`UPDATE gyvft_reward_lots SET removed=5`;
      await sql`UPDATE gyvft_reward_orders SET hold_basis='payment',delivered_at=NULL`;
      await sql`UPDATE gyvft_customer_rollout SET state='ready',attempt_id=${randomUUID()}::uuid`;
      await processClientRollout(20000);
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 17,
      });
      expect(
        (await sql`SELECT * FROM gyvft_customer_accounts`)[0],
      ).toMatchObject({ id: a.id, password_hash: a.password_hash });
      expect(
        (await sql`SELECT removed FROM gyvft_reward_lots`)[0].removed,
      ).toBe(5);
      expect(
        (await sql`SELECT hold_basis FROM gyvft_reward_orders`)[0].hold_basis,
      ).toBe("payment");
    });
    it("retains an error instead of assigning zero when native identity or history is incomplete", async () => {
      await beginClientRollout({});
      await scanClientRollout(null);
      orders[0].customer!.id = "gid://shopify/Customer/99";
      const r = await processClientRollout(20000);
      expect(r.counts).toMatchObject({ errors: 1, imported: 0 });
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_reward_orders`)[0].n,
      ).toBe(0);
      expect(
        (await clientRolloutReport("errors")).rows[0].last_error,
      ).toContain("ownership");
    });
    it("daily order sync allocates a new retail purchase and preserves delivery-based pending", async () => {
      await batch();
      orders.push({
        ...order("gid://shopify/Order/43"),
        fulfillments: [{ ...order().fulfillments[0], deliveredAt: ago(20) }],
      });
      await syncRewardOrders();
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 22,
      });
      expect((await rewardWallet(contact.id)).pending).toBe(22);
      await reconcileEarnings(sql, contact.id);
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 22,
      });
    });

    it("does not let delivery refresh bypass a business-review hold", async () => {
      await batch();
      await sql`UPDATE gyvft_reward_orders SET classification='review',eligible_paise=0,reason='Business hold',delivery_checked_at=NULL`;
      orders[0].fulfillments[0].deliveredAt = ago(20);
      expect(await refreshDeliveryHolds()).toMatchObject({ checked: 0 });
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 0,
      });
    });
    it("does not credit a changed email into an already-bound account", async () => {
      await batch();
      const [account] = await sql`SELECT id FROM gyvft_customer_accounts`;
      await sql`UPDATE gyvft_reward_wallets SET account_id=${account.id}::uuid,verified_at=now() WHERE customer_id=${contact.id}`;
      orders[0].customer!.defaultEmailAddress!.emailAddress =
        "changed@example.test";
      orders[0].fulfillments[0].deliveredAt = ago(20);
      await sql`UPDATE gyvft_reward_orders SET delivery_checked_at=NULL`;
      await refreshDeliveryHolds();
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 0,
      });
      orders.push({ ...orders[0], id: "gid://shopify/Order/43" });
      await syncRewardOrders();
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_reward_orders`)[0].n,
      ).toBe(1);
      expect(
        (await clientRolloutReport("errors")).rows[0].last_error,
      ).toContain("email differs");
    });
    it("holds changed, unearned owner-reviewed evidence instead of releasing the old approval", async () => {
      await batch();
      await sql`UPDATE gyvft_reward_orders SET classification='review',reviewed_paise=110000,reviewed_version=updated_at`;
      orders[0].updatedAt = ago(1);
      orders[0].fulfillments[0].deliveredAt = ago(20);
      await sql`UPDATE gyvft_customer_rollout SET state='ready',attempt_id=${randomUUID()}::uuid`;
      await processClientRollout(20000);
      expect(await walletTotals(sql, contact.id)).toMatchObject({
        available: 0,
      });
      expect((await rewardSources(sql, contact.id)).entries[0].status).toBe(
        "Needs review",
      );
    });

    it("pauses provider throttling without zeroing or marking a customer as an error", async () => {
      await beginClientRollout({});
      await scanClientRollout(null);
      const normal = state.shop.getMockImplementation()!;
      state.shop.mockImplementation((q: string) => {
        if (q.includes("query GYVFTRewardConnection"))
          throw new ShopifyError("Fixture capacity pause", {
            code: "SHOPIFY_GRAPHQL_FAILED",
            providerCode: "THROTTLED",
          });
        return normal(q);
      });
      const paused = await processClientRollout(20000);
      expect(paused).toMatchObject({
        retryAfterMs: 12000,
        counts: { remaining: 1, errors: 0, imported: 0 },
      });
      expect(
        (await sql`SELECT count(*)::int AS n FROM gyvft_customer_accounts`)[0]
          .n,
      ).toBe(0);
      state.shop.mockImplementation(normal);
      expect((await processClientRollout(20000)).counts).toMatchObject({
        imported: 1,
        pending: 22,
        errors: 0,
      });
    });
    it("does not race a global scan ahead of the business-contact inventory", async () => {
      await beginClientRollout({});
      state.shop.mockClear();
      expect(await syncRewardOrders()).toMatchObject({
        busy: true,
        processed: 0,
      });
      expect(state.shop).not.toHaveBeenCalled();
    });
  },
);

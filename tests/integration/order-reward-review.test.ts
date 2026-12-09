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
const state = vi.hoisted(() => ({ shop: vi.fn() }));
vi.mock("@/lib/database/client", () => ({
  getSql: () => sql,
  withTransaction: <T>(fn: (tx: Sql) => Promise<T>) =>
    sql.begin((tx) => fn(tx as unknown as Sql)),
}));
vi.mock("@/lib/customer/shopify", () => ({ shopifyRequest: state.shop }));
import {
  orderReviewDetails,
  previewOrderReview,
  applyOrderReview,
} from "@/lib/rewards/order-review";
import { fingerprint, walletTotals } from "@/lib/rewards/store";
import { rewardOrderFact } from "@/services/shopify/rewards";
import { POST } from "@/app/api/operations/rewards/route";
const uri = process.env.TEST_OPERATIONS_REWARDS_DB_URL,
  schema = "order_review_" + randomUUID().replaceAll("-", "");
const customer = "gid://shopify/Customer/1",
  other = "gid://shopify/Customer/2",
  id = "gid://shopify/Order/9000000000001";
const bag = (amount: string) => ({
  shopMoney: { amount, currencyCode: "INR" },
});
function order() {
  return {
    id,
    name: "#DEMO-001",
    createdAt: "2026-10-16T06:27:00Z",
    updatedAt: "2026-10-16T06:28:00Z",
    test: false,
    cancelledAt: null,
    sourceName: "shopify_draft_order",
    tags: [] as string[],
    taxesIncluded: true,
    displayFinancialStatus: "PAID",
    purchasingEntity: { __typename: "Customer" },
    customer: {
      id: customer,
      defaultEmailAddress: { emailAddress: "review@example.test" },
    },
    transactions: [
      { kind: "SALE", status: "SUCCESS", processedAt: "2026-10-16T06:27:00Z" },
    ],
    totalOutstandingSet: bag("0.00"),
    lineItems: {
      pageInfo: { hasNextPage: false },
      nodes: ["Mayura Pencil Pouch", "Varanams Pencil Pouch"].map(
        (title, n) => ({
          id: "L" + n,
          title,
          isGiftCard: false,
          quantity: 5,
          currentQuantity: 5,
          product: { id: "P" + n },
          variant: { id: "V" + n },
          originalTotalSet: bag("575.00"),
          discountAllocations: [{ allocatedAmountSet: bag("25.00") }],
          taxLines: [{ priceSet: bag("26.19") }],
        }),
      ),
    },
    discountApplications: { pageInfo: { hasNextPage: false }, nodes: [] },
  };
}
let raw = order();
const input = (decision: "retail" | "exclude" = "retail") => ({
  requestId: randomUUID(),
  customerId: customer,
  orderId: id,
  providerHash: fingerprint(rewardOrderFact(raw)),
  decision,
  eligiblePaise: decision === "retail" ? 104762 : 0,
  reason: "Retail paid invoice confirmed by Operations",
});
async function snapshot() {
  return JSON.stringify(
    await sql`SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_orders t) orders,(SELECT jsonb_agg(to_jsonb(t) ORDER BY order_id) FROM gyvft_reward_lots t) lots,(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_ledger t) ledger,(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_imports t) imports,(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_customer_accounts t) accounts`,
  );
}
describe.skipIf(!uri)(
  "specific order reward reviews in an isolated database",
  () => {
    beforeAll(async () => {
      const target = new URL(uri!);
      if (
        target.hostname !== "127.0.0.1" ||
        !["55447", "55457"].includes(target.port) ||
        target.pathname !== "/gyvft_gallery_test"
      )
        throw Error("Dedicated localhost fixture required");
      sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
      await sql.unsafe("CREATE SCHEMA " + schema);
      await sql.unsafe("SET search_path TO " + schema);
      await sql.unsafe(
        "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
      );
      for (const file of [
        "20261112000000_customer_portal.sql",
        "20261114000001_customer_accounts.sql",
        "20261125000001_d2c_rewards.sql",
      ])
        await sql.unsafe(readFileSync("supabase/migrations/" + file, "utf8"));
      vi.stubEnv("SETUP_SECRET", "local-order-review-only");
      vi.stubEnv("DATABASE_URL", uri!);
    });
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_customer_accounts,gyvft_reward_wallets,gyvft_reward_orders,gyvft_reward_lots,gyvft_reward_ledger,gyvft_reward_coupons,gyvft_reward_imports CASCADE",
      );
      const [a] =
        await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) VALUES('review@example.test','preserved-password') RETURNING id`;
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id) VALUES(${customer},'review@example.test',${a.id}),(${other},'other@example.test',NULL)`;
      raw = order();
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES(${id},${customer},'review@example.test',${raw.createdAt},${raw.transactions[0].processedAt},${raw.updatedAt},'review','Confirm retail classification and merchandise amount',0,${fingerprint(rewardOrderFact(raw))},true,false),('gid://shopify/Order/2',${other},'other@example.test',${raw.createdAt},${raw.transactions[0].processedAt},${raw.updatedAt},'review','Other customer',0,'other',true,false)`;
      await sql`UPDATE gyvft_reward_settings SET enabled=false`;
      state.shop.mockReset();
      state.shop.mockImplementation(async (query: string) => {
        if (!query.startsWith("query GYVFTRewardReviewOrder"))
          throw Error("Unexpected provider request");
        return { order: raw };
      });
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    it("loads a paid draft order with the actual discount/GST calculation without changing it", async () => {
      const before = await snapshot();
      expect(await orderReviewDetails(customer, id)).toMatchObject({
        name: "#DEMO-001",
        source: "shopify_draft_order",
        originalPaise: 115000,
        discountPaise: 5000,
        includedTaxPaise: 5238,
        candidatePaise: 104762,
        blocked: false,
        complete: true,
        authorised: false,
      });
      expect(await snapshot()).toBe(before);
    });
    it("previews approval and allocation of only this order without saved writes", async () => {
      const before = await snapshot();
      expect(await previewOrderReview(input())).toMatchObject({
        beforeAvailable: 0,
        afterAvailable: 20,
        beforePending: 0,
        afterPending: 0,
        earnedChange: 20,
      });
      expect(await snapshot()).toBe(before);
    });
    it("applies once, authorises only this order, records evidence and survives a provider outage on replay", async () => {
      const i = input(),
        p = await previewOrderReview(i);
      expect(await applyOrderReview(i, p.token)).toMatchObject({
        alreadyApplied: false,
        points: 20,
      });
      state.shop.mockRejectedValue(Error("Fixture unavailable"));
      expect(await applyOrderReview(i, "expired-token")).toMatchObject({
        alreadyApplied: true,
        points: 20,
      });
      expect((await walletTotals(sql, customer)).available).toBe(20);
      expect(
        (
          await sql`SELECT authorised FROM gyvft_reward_orders WHERE id='gid://shopify/Order/2'`
        )[0].authorised,
      ).toBe(false);
      expect(await sql`SELECT * FROM gyvft_reward_imports`).toHaveLength(1);
      expect(
        (
          await sql`SELECT detail FROM gyvft_reward_ledger WHERE kind='review'`
        )[0].detail,
      ).toContain(i.reason);
      expect(
        (await sql`SELECT enabled FROM gyvft_reward_settings`)[0].enabled,
      ).toBe(false);
      expect(
        (await sql`SELECT password_hash FROM gyvft_customer_accounts`)[0]
          .password_hash,
      ).toBe("preserved-password");
    });
    it("includes fractional carry from earlier eligible orders in the preview", async () => {
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES('gid://shopify/Order/0',${customer},'review@example.test','2026-09-01','2026-09-01','2026-09-01','d2c','Earlier paid retail',2500,'earlier',false,true)`;
      expect(await previewOrderReview(input())).toMatchObject({
        beforeAvailable: 0,
        afterAvailable: 21,
        earnedChange: 21,
      });
    });
    it("keeps recently paid approved points pending instead of making them available early", async () => {
      raw.transactions[0].processedAt = new Date(
        Date.now() - 86400000,
      ).toISOString();
      const i = input(),
        p = await previewOrderReview(i);
      expect(p).toMatchObject({
        beforeAvailable: 0,
        afterAvailable: 0,
        afterPending: 20,
        earnedChange: 0,
      });
      await applyOrderReview(i, p.token);
      expect((await walletTotals(sql, customer)).available).toBe(0);
      expect(
        (
          await sql`SELECT authorised FROM gyvft_reward_orders WHERE id=${id}`
        )[0].authorised,
      ).toBe(true);
    });
    it("records a deliberate exclusion with zero credit", async () => {
      const i = input("exclude"),
        p = await previewOrderReview(i);
      expect(p.afterAvailable).toBe(0);
      await applyOrderReview(i, p.token);
      expect((await walletTotals(sql, customer)).available).toBe(0);
      expect(
        (
          await sql`SELECT reviewed_paise FROM gyvft_reward_orders WHERE id=${id}`
        )[0].reviewed_paise,
      ).toBe("0");
    });
    it("does not override hard exclusions or invent an amount above the confirmed merchandise", async () => {
      raw.tags = ["wholesale"];
      const i = input();
      await expect(previewOrderReview(i)).rejects.toThrow(/cannot be approved/);
      raw.tags = [];
      await expect(
        previewOrderReview({ ...input(), eligiblePaise: 110000 }),
      ).rejects.toThrow(/no higher/);
    });
    it("rejects stale Shopify evidence, changed decisions and tampered previews atomically", async () => {
      const i = input(),
        p = await previewOrderReview(i),
        before = await snapshot();
      raw.lineItems.nodes[0].discountAllocations[0].allocatedAmountSet =
        bag("30.00");
      await expect(applyOrderReview(i, p.token)).rejects.toThrow(
        /Aarla changed/,
      );
      expect(await snapshot()).toBe(before);
      raw = order();
      await expect(
        applyOrderReview(
          { ...i, reason: "Different decision evidence" },
          p.token,
        ),
      ).rejects.toThrow(/preview/);
      await expect(applyOrderReview(i, p.token + "a")).rejects.toThrow(
        /preview/,
      );
      expect(await snapshot()).toBe(before);
    });
    it("rejects wallet changes and never transfers an order to another customer", async () => {
      const i = input(),
        p = await previewOrderReview(i);
      await sql`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${customer},'note',0,'not-financial','Nonfinancial note')`;
      await sql`UPDATE gyvft_reward_orders SET snapshot_hash='new-snapshot' WHERE id=${id}`;
      const before = await snapshot();
      await expect(applyOrderReview(i, p.token)).rejects.toThrow(
        /wallet or order changed/,
      );
      await expect(orderReviewDetails(other, id)).rejects.toThrow(
        /does not belong/,
      );
      expect(await snapshot()).toBe(before);
    });
    it("serialises concurrent retries and rejects request-id reuse for a different decision", async () => {
      const i = input(),
        p = await previewOrderReview(i),
        results = await Promise.all([
          applyOrderReview(i, p.token),
          applyOrderReview(i, p.token),
        ]);
      expect(results.filter((r) => r.alreadyApplied)).toHaveLength(1);
      expect((await walletTotals(sql, customer)).available).toBe(20);
      await expect(
        applyOrderReview(
          { ...i, reason: "A different justification" },
          p.token,
        ),
      ).rejects.toThrow(/different action/);
    });
    it("rejects an older preview from a second operator after the first operator allocates the order", async () => {
      const one = input(),
        two = input(),
        a = await previewOrderReview(one),
        b = await previewOrderReview(two);
      await applyOrderReview(one, a.token);
      await expect(applyOrderReview(two, b.token)).rejects.toThrow(
        /wallet or order changed/,
      );
      expect((await walletTotals(sql, customer)).available).toBe(20);
      expect(await sql`SELECT * FROM gyvft_reward_imports`).toHaveLength(1);
    });
    it("requires an explicit retained amount on an incomplete snapshot and caps it by the native subtotal", async () => {
      raw.lineItems.nodes.pop();
      raw.lineItems.pageInfo.hasNextPage = true;
      state.shop.mockResolvedValue({
        order: { ...raw, currentSubtotalPriceSet: bag("1100.00") },
      });
      const i = { ...input(), eligiblePaise: 104762 };
      expect((await previewOrderReview(i)).afterAvailable).toBe(20);
      await expect(
        previewOrderReview({ ...input(), eligiblePaise: 110001 }),
      ).rejects.toThrow(/no higher/);
    });
    it("requires operator access and explicit apply confirmation", async () => {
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
        (
          await POST(
            request({
              op: "order_review_details",
              customerId: customer,
              orderId: id,
            }),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await POST(
            request(
              {
                op: "order_review_apply",
                input: input(),
                token: "x".repeat(40),
              },
              "local-order-review-only",
            ),
          )
        ).status,
      ).toBe(400);
      expect(state.shop).not.toHaveBeenCalled();
    });
  },
);

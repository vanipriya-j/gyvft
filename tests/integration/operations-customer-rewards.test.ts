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
vi.mock("@/lib/customer/shopify", async (original) => ({
  ...(await original<typeof import("@/lib/customer/shopify")>()),
  shopifyRequest: state.shop,
}));
import {
  listRewardCustomers,
  rewardCustomerDetail,
  rewardCustomerActivity,
  rewardCustomerCoupons,
  rewardCustomerSources,
} from "@/lib/rewards/operations-report";
import {
  operationsCustomerGifts,
  operationsCustomerAccounts,
  operationsCustomerPurchases,
} from "@/lib/customer/operations-customers";
import { POST as rewardsPost } from "@/app/api/operations/rewards/route";
import { POST as accountsPost } from "@/app/api/operations/requests/route";
import { demoAccountIds } from "@/lib/customer/demo-accounts";
import { markWhatsAppSent } from "@/lib/customer/operations-outreach";
const uri = process.env.TEST_OPERATIONS_REWARDS_DB_URL,
  schema = "ops_rewards_" + randomUUID().replaceAll("-", "");
let a: string, b: string, c: string;
const wa = "gid://shopify/Customer/1",
  wb = "gid://shopify/Customer/2";
const target = { kind: "wallet" as const, id: wa };
const snapshot = async () =>
  JSON.stringify(
    await sql`SELECT
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_customer_accounts t) AS accounts,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY customer_id) FROM gyvft_reward_wallets t) AS wallets,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_orders t) AS orders,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY order_id) FROM gyvft_reward_lots t) AS lots,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_ledger t) AS ledger,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_reward_coupons t) AS coupons,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM gyvft_customer_events t) AS outreach`,
  );
describe.skipIf(!uri)(
  "read-only Operations customer and rewards reports",
  () => {
    beforeAll(async () => {
      const url = new URL(uri!);
      if (
        url.hostname !== "127.0.0.1" ||
        !["55447", "55457"].includes(url.port) ||
        url.pathname !== "/gyvft_gallery_test"
      )
        throw Error("Dedicated localhost report fixture required");
      sql = postgres(uri!, { max: 1, prepare: false, onnotice() {} });
      await sql.unsafe(`CREATE SCHEMA ${schema}`);
      await sql.unsafe(`SET search_path TO ${schema}`);
      await sql.unsafe(
        "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$",
      );
      for (const file of [
        "20261112000000_customer_portal.sql",
        "20261114000001_customer_accounts.sql",
        "20261114000003_customer_observability.sql",
        "20261124000003_operations_intake.sql",
        "20261125000001_d2c_rewards.sql",
      ])
        await sql.unsafe(readFileSync("supabase/migrations/" + file, "utf8"));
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
        gifting.match(
          /ALTER TABLE customer_projects ADD COLUMN IF NOT EXISTS is_draft[^;]+;/,
        )![0],
      );
      vi.stubEnv("DATABASE_URL", uri!);
      vi.stubEnv("SETUP_SECRET", "ops-rewards-fixture-only");
    });
    beforeEach(async () => {
      await sql.unsafe(
        "TRUNCATE gyvft_customer_accounts,gyvft_customer_profiles,gyvft_reward_wallets,gyvft_reward_orders,gyvft_reward_lots,gyvft_reward_ledger,gyvft_reward_coupons CASCADE",
      );
      [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
      await sql`INSERT INTO gyvft_customer_accounts(id,email,password_hash) VALUES(${a},'alice@example.test','keep-alice'),(${b},'bob@example.test','keep-bob'),(${c},'new@example.test','keep-new')`;
      await sql`INSERT INTO gyvft_customer_profiles(account_id,name) VALUES(${a},'Alice Example'),(${b},'Bob Example'),(${c},'New Customer')`;
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email,account_id,verified_email,verified_at) VALUES(${wa},'alice@example.test',${a},'alice@example.test',now()),(${wb},'bob@example.test',${b},'bob@example.test',now())`;
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES
   ('gid://shopify/Order/1',${wa},'alice@example.test',now()-interval '30 days',now()-interval '30 days',now(),'d2c','fixture',500000,'one',true,true),
   ('gid://shopify/Order/2',${wa},'alice@example.test',now()-interval '1 day',now()-interval '1 day',now(),'d2c','fixture',5000,'two',true,true),
   ('gid://shopify/Order/3',${wa},'alice@example.test',now()-interval '40 days',now()-interval '40 days',now(),'review','fixture review',0,'three',true,false)`;
      await sql`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,spent,held,expired,available_at,expires_at) VALUES('gid://shopify/Order/1',${wa},100,20,10,5,now()-interval '15 days',now()+interval '300 days')`;
      await sql`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) SELECT ${wa},'earn',1,'fixture-'||n,'Entry '||n FROM generate_series(1,65) n`;
      await sql`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${wb},'earn',999,'private','Other wallet activity')`;
      const codes = Array.from({ length: 30 }, (_, i) => ({
        id: randomUUID(),
        code: "GYVFTR-FIXTURE-" + i,
      }));
      for (const row of codes)
        await sql`INSERT INTO gyvft_reward_coupons(id,customer_id,kind,code,points,minimum_paise,collection_id,state,created_at,expires_at) VALUES(${row.id},${wa},'points',${row.code},20,8000,'all','redeemed','2026-01-01T00:00:00.123456Z','2026-01-02')`;
      await sql`INSERT INTO customer_projects(customer_account_id,customer_email,title,kind,stage,paid_paise,is_draft) VALUES
    (${a},'alice@example.test','Delivered gift','project',10,300000,false),(${a},'alice@example.test','Gift in progress','project',7,100000,false),
    (${a},'alice@example.test','Open enquiry','enquiry',0,0,false),(${a},'alice@example.test','Private draft','project',0,0,true)`;
      state.shop.mockReset();
    });
    afterAll(async () => {
      await sql?.end();
      vi.unstubAllEnvs();
    });
    it("shows only the selected customer’s published gifts and requests without writes", async () => {
      const before = await snapshot();
      const gifts = await operationsCustomerGifts(a, 0);
      expect(gifts.gifts.map((g) => g.title).sort()).toEqual([
        "Delivered gift",
        "Gift in progress",
        "Open enquiry",
      ]);
      expect((await operationsCustomerGifts(b, 0)).gifts).toEqual([]);
      expect((await operationsCustomerGifts(a, 1)).gifts).toEqual([]);
      expect(await snapshot()).toBe(before);
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("reports accurate saved totals, pending holds and a full account identity without mutating records", async () => {
      const before = await snapshot();
      const result = await rewardCustomerDetail(target);
      expect(result.customer).toMatchObject({
        name: "Alice Example",
        accountId: a,
        verified: true,
        balances: {
          earned: 100,
          available: 65,
          pending: 1,
          reserved: 10,
          spent: 20,
          expired: 5,
          debt: 0,
        },
      });
      expect(result.awaitingApproval).toBe(1);
      expect(result.activity.entries).toHaveLength(50);
      expect(result.coupons.entries).toHaveLength(25);
      expect(await snapshot()).toBe(before);
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("explains recorded earnings, holds, approval and zero balances without changing data", async () => {
      const before = await snapshot(),
        detail = await rewardCustomerDetail(target);
      expect(detail.explanation).toMatchObject({
        orderCount: 3,
        orderEarned: 100,
        manualAdded: 0,
        expectedOrderPoints: 100,
        holdDays: 14,
        paisePerPoint: 5000,
      });
      expect(
        detail.explanation.sources.entries.find((s) => s.id.endsWith("/1")),
      ).toMatchObject({
        earned: 100,
        eligiblePaise: 500000,
        status: "Credited",
        used: 20,
        reserved: 10,
        expired: 5,
      });
      expect(
        detail.explanation.sources.entries.find((s) => s.id.endsWith("/2"))
          ?.status,
      ).toBe("14-day hold");
      expect(detail.explanation.reasons.join(" ")).toMatch(
        /awaiting allocation approval/,
      );
      const zero = await rewardCustomerDetail({ kind: "wallet", id: wb });
      expect(zero.explanation.reasons.join(" ")).toMatch(
        /No orders have been imported/,
      );
      const noWallet = await rewardCustomerDetail({ kind: "account", id: c });
      expect(noWallet.explanation.reasons.join(" ")).toMatch(
        /No rewards wallet/,
      );
      expect(await snapshot()).toBe(before);
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("carries fractional spend across orders and reports manual credit provenance separately", async () => {
      await sql`UPDATE gyvft_reward_orders SET eligible_paise=2500 WHERE id='gid://shopify/Order/1'`;
      await sql`UPDATE gyvft_reward_lots SET earned=0,spent=0,held=0,expired=0 WHERE order_id='gid://shopify/Order/1'`;
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,email,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES('gid://shopify/Order/4',${wa},'alice@example.test',now()-interval '29 days',now()-interval '29 days',now(),'d2c','fixture',2500,'four',false,true)`;
      await sql`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,available_at,expires_at) VALUES('gid://shopify/Order/4',${wa},1,now()-interval '15 days',now()+interval '300 days')`;
      const reference = randomUUID(),
        manual = "gyvft://points/" + reference;
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,created_at,paid_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) VALUES(${manual},${wa},now(),now(),now(),'excluded','Administrative point credit',0,'manual',false,true)`;
      await sql`INSERT INTO gyvft_reward_lots(order_id,customer_id,earned,available_at,expires_at) VALUES(${manual},${wa},50,now(),now()+interval '365 days')`;
      await sql`INSERT INTO gyvft_reward_ledger(customer_id,kind,points,reference,detail) VALUES(${wa},'manual-add',50,${reference},'Owner approved thank-you points')`;
      const before = await snapshot(),
        explanation = (await rewardCustomerDetail(target)).explanation;
      expect(explanation).toMatchObject({
        orderCount: 4,
        orderEarned: 1,
        manualAdded: 50,
        expectedOrderPoints: 1,
      });
      expect(
        explanation.sources.entries.find((s) => s.id.endsWith("/4")),
      ).toMatchObject({
        carryInPaise: 2500,
        carryOutPaise: 0,
        expected: 1,
        earned: 1,
      });
      expect(
        explanation.sources.entries.find((s) => s.id === manual),
      ).toMatchObject({
        manual: true,
        reason: "Owner approved thank-you points",
        earned: 50,
      });
      expect(await snapshot()).toBe(before);
    });
    it("paginates complete order provenance without crossing wallets", async () => {
      await sql`INSERT INTO gyvft_reward_orders(id,customer_id,created_at,updated_at,classification,reason,eligible_paise,snapshot_hash,is_historical,authorised) SELECT 'gid://shopify/Order/'||n,${wa},'2026-01-01T00:00:00.123456Z',now(),'excluded','Not fully paid',0,'source-'||n,false,false FROM generate_series(100,159) n`;
      const first = (await rewardCustomerDetail(target)).explanation.sources,
        second = await rewardCustomerSources(wa, first.next),
        third = await rewardCustomerSources(wa, second.next);
      expect(
        new Set(
          [...first.entries, ...second.entries, ...third.entries].map(
            (s) => s.id,
          ),
        ).size,
      ).toBe(63);
      expect(third.next).toBeNull();
      expect((await rewardCustomerSources(wb, null)).entries).toEqual([]);
    });
    it("sorts names, points and project counts across the full customer list before paging", async () => {
      await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) SELECT 'sort-'||n||'@example.test','fixture' FROM generate_series(1,35) n`;
      await sql`UPDATE gyvft_customer_accounts SET created_at='2000-01-01' WHERE id=${a}`;
      const before = await snapshot();
      for (const key of ["points", "gifts", "open"] as const) {
        const first = await operationsCustomerAccounts("", 0, {
          key,
          direction: "desc",
        });
        expect(first.customers[0].id).toBe(a);
        expect(first.hasMore).toBe(true);
      }
      expect(
        (
          await operationsCustomerAccounts("", 0, {
            key: "name",
            direction: "asc",
          })
        ).customers[0].name,
      ).toBe("Alice Example");
      expect(
        (
          await operationsCustomerAccounts("", 1, {
            key: "points",
            direction: "desc",
          })
        ).customers,
      ).toHaveLength(13);
      expect(await snapshot()).toBe(before);
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("sorts confirmed lifetime purchases globally and returns page totals without writes", async () => {
      await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) SELECT 'purchase-sort-'||n||'@example.test','fixture' FROM generate_series(1,26) n`;
      await sql`UPDATE gyvft_customer_accounts SET created_at='2000-01-01' WHERE id=${b}`;
      state.shop.mockImplementation(
        async (query: string, variables: { ids?: string[] }) =>
          query.includes("Email")
            ? {
                customers: {
                  nodes: [],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              }
            : {
                nodes: variables.ids!.map((id) => ({
                  __typename: "Customer",
                  id,
                  amountSpent: {
                    amount: id === wb ? "9999.00" : "0.00",
                    currencyCode: "INR",
                  },
                  numberOfOrders: "1",
                })),
              },
      );
      const before = await snapshot(),
        descending = await operationsCustomerAccounts("", 0, {
          key: "purchased",
          direction: "desc",
        }),
        ascending = await operationsCustomerAccounts("", 0, {
          key: "purchased",
          direction: "asc",
        });
      expect(descending.customers[0].id).toBe(b);
      expect(descending.purchases?.[b].amountPaise).toBe(999900);
      expect(ascending.customers[0].id).toBe(a);
      expect(ascending.purchases?.[a].amountPaise).toBe(0);
      expect(descending.hasMore).toBe(true);
      expect(await snapshot()).toBe(before);
      expect(
        state.shop.mock.calls.every(([query]) => query.startsWith("query ")),
      ).toBe(true);
    });
    it("paginates all ledger entries and coupons without missing same-microsecond records or mixing customers", async () => {
      const first = await rewardCustomerDetail(target);
      const rest = await rewardCustomerActivity(wa, first.activity.next);
      expect([...first.activity.entries, ...rest.entries]).toHaveLength(65);
      expect(rest.next).toBeNull();
      expect(
        rest.entries.some((e) => e.detail === "Other wallet activity"),
      ).toBe(false);
      const more = await rewardCustomerCoupons(wa, first.coupons.next);
      expect(
        new Set([...first.coupons.entries, ...more.entries].map((c) => c.id))
          .size,
      ).toBe(30);
      expect(more.next).toBeNull();
    });
    it("retains bigint ledger cursors without rounding and rejects nonexistent customers", async () => {
      await sql`INSERT INTO gyvft_reward_ledger(id,customer_id,kind,points,reference,detail) VALUES(9007199254740995,${wa},'earn',1,'big','Big cursor')`;
      const result = await rewardCustomerActivity(wa, null);
      expect(result.entries[0].id).toBe("9007199254740995");
      expect(
        (await rewardCustomerActivity(wa, "9007199254740995")).entries.some(
          (e) => e.id === "9007199254740995",
        ),
      ).toBe(false);
      await expect(
        rewardCustomerDetail({
          kind: "wallet",
          id: "gid://shopify/Customer/999",
        }),
      ).rejects.toThrow("not found");
    });
    it("finds accounts without wallets and recognises unverified email matches without binding them", async () => {
      expect((await listRewardCustomers("New", 0)).customers[0]).toMatchObject({
        accountId: c,
        walletId: null,
        balances: { available: 0 },
      });
      const empty = await rewardCustomerDetail({ kind: "account", id: c });
      expect(empty.coupons.entries).toEqual([]);
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email) VALUES('gid://shopify/Customer/3','new@example.test')`;
      const found = await listRewardCustomers("new@example.test", 0);
      expect(found.customers).toHaveLength(1);
      expect(found.customers[0]).toMatchObject({
        accountId: c,
        verified: false,
        walletId: "gid://shopify/Customer/3",
      });
      expect(
        (
          await sql`SELECT account_id FROM gyvft_reward_wallets WHERE customer_id='gid://shopify/Customer/3'`
        )[0].account_id,
      ).toBeNull();
    });
    it("flags stale calculation instead of adjusting or expiring points on a report read", async () => {
      await sql`UPDATE gyvft_reward_lots SET expires_at=now()-interval '1 day',last_calculated_at=now()-interval '2 days'`;
      const before = await snapshot();
      expect(
        (await rewardCustomerDetail(target)).customer.balances,
      ).toMatchObject({ available: 65, updateDue: true });
      expect(await snapshot()).toBe(before);
    });
    it("provides the customer table counts and reward totals without treating enquiries or drafts as gifts", async () => {
      const before = await snapshot();
      const result = await operationsCustomerAccounts("Alice", 0);
      expect(result.customers).toHaveLength(1);
      expect(result.customers[0]).toMatchObject({
        id: a,
        gifts: 2,
        delivered: 1,
        open_requests: 2,
        verified_paid_paise: 400000,
        rewards_available: 65,
        rewards_pending: 1,
        rewards_reserved: 10,
        reward_target: target,
      });
      expect(await snapshot()).toBe(before);
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("searches literal wildcards and paginates beyond the old customer list limit", async () => {
      await sql`UPDATE gyvft_customer_profiles SET name='Percent_% customer' WHERE account_id=${a}`;
      expect(
        (await operationsCustomerAccounts("%", 0)).customers.map((c) => c.id),
      ).toEqual([a]);
      expect(
        (await listRewardCustomers("_", 0)).customers.map((c) => c.accountId),
      ).toEqual([a]);
      await sql`INSERT INTO gyvft_customer_accounts(email,password_hash) SELECT 'extra-'||n||'@example.test','fixture' FROM generate_series(1,51) n`;
      const one = await operationsCustomerAccounts("", 0),
        two = await operationsCustomerAccounts("", 1),
        three = await operationsCustomerAccounts("", 2);
      expect(
        new Set(
          [...one.customers, ...two.customers, ...three.customers].map(
            (c) => c.id,
          ),
        ).size,
      ).toBe(54);
      expect(three.hasMore).toBe(false);
    });
    it("persists explicit WhatsApp confirmations, retries without duplicates and reports each customer separately", async () => {
      const input = {
        account_id: a,
        kind: "introduction",
        request_id: randomUUID(),
        confirm: true,
      };
      const first = await markWhatsAppSent(input);
      expect(first.kind).toBe("introduction");
      expect(await markWhatsAppSent(input)).toEqual(first);
      expect(
        await markWhatsAppSent({ ...input, request_id: randomUUID() }),
      ).toEqual(first);
      const events =
        await sql`SELECT account_id,event_type,metadata FROM gyvft_customer_events`;
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        account_id: a,
        event_type: "message.sent",
        metadata: {
          operation: "operations-whatsapp",
          code: "WHATSAPP_INTRO_SENT",
        },
      });
      expect(Object.keys(events[0].metadata).sort()).toEqual([
        "code",
        "operation",
      ]);
      const before = await snapshot();
      expect(
        (await operationsCustomerAccounts("Alice", 0)).customers[0],
      ).toMatchObject({
        whatsapp_introduction_sent_at: first.markedAt,
        whatsapp_signup_sent_at: null,
      });
      expect(
        (await operationsCustomerAccounts("Bob", 0)).customers[0]
          .whatsapp_introduction_sent_at,
      ).toBeNull();
      expect(await snapshot()).toBe(before);
      await expect(
        markWhatsAppSent({ ...input, kind: "signup" }),
      ).rejects.toThrow("different sent mark");
      await expect(
        markWhatsAppSent({ ...input, account_id: b }),
      ).rejects.toThrow("different sent mark");
      expect(await snapshot()).toBe(before);
    });
    it("allows both previously sent WhatsApps to be marked without imposing a sending sequence", async () => {
      const signup = await markWhatsAppSent({
        account_id: a,
        kind: "signup",
        request_id: randomUUID(),
        confirm: true,
      });
      const [one, two] = await Promise.all(
        [1, 2].map(() =>
          markWhatsAppSent({
            account_id: a,
            kind: "introduction",
            request_id: randomUUID(),
            confirm: true,
          }),
        ),
      );
      expect(one).toEqual(two);
      expect(await sql`SELECT id FROM gyvft_customer_events`).toHaveLength(2);
      expect(
        (await operationsCustomerAccounts("Alice", 0)).customers[0],
      ).toMatchObject({
        whatsapp_signup_sent_at: signup.markedAt,
        whatsapp_introduction_sent_at: one.markedAt,
      });
    });
    it("protects the WhatsApp mark endpoint and requires an explicit valid confirmation", async () => {
      const input = {
        op: "whatsapp_mark_sent",
        account_id: a,
        kind: "introduction",
        request_id: randomUUID(),
        confirm: true,
      };
      const request = (body: unknown, secret = "ops-rewards-fixture-only") =>
        new Request("https://www.gyvft.com/api/operations/requests", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-setup-secret": secret,
          },
          body: JSON.stringify(body),
        });
      const before = await snapshot();
      expect((await accountsPost(request(input, "wrong"))).status).toBe(401);
      expect(
        (await accountsPost(request({ ...input, confirm: false }))).status,
      ).toBe(400);
      expect(
        (await accountsPost(request({ ...input, kind: "arbitrary" }))).status,
      ).toBe(400);
      expect(
        (await accountsPost(request({ ...input, phone: "must-not-store" })))
          .status,
      ).toBe(400);
      expect(
        (await accountsPost(request({ ...input, account_id: randomUUID() })))
          .status,
      ).toBe(404);
      expect(await snapshot()).toBe(before);
      expect((await accountsPost(request(input))).status).toBe(200);
      expect(await sql`SELECT id FROM gyvft_customer_events`).toHaveLength(1);
    });
    it("reads Shopify lifetime purchase totals separately from GYVFT payments and does not create or sync customers", async () => {
      state.shop.mockResolvedValue({
        nodes: [
          {
            __typename: "Customer",
            id: wa,
            amountSpent: { amount: "1234.56", currencyCode: "INR" },
            numberOfOrders: "7",
            defaultPhoneNumber: { phoneNumber: "+91 98765 43210" },
          },
        ],
      });
      expect((await operationsCustomerPurchases([a]))[a]).toEqual({
        state: "confirmed",
        amountPaise: 123456,
        orders: 7,
        currency: "INR",
        phone: "+919876543210",
      });
      expect(state.shop.mock.calls[0][1]).toEqual({ ids: [wa] });
      expect(state.shop.mock.calls.every(([q]) => q.startsWith("query "))).toBe(
        true,
      );
      expect(
        (await operationsCustomerAccounts("Alice", 0)).customers[0]
          .verified_paid_paise,
      ).toBe(400000);
    });
    it("never replaces unavailable purchase totals with zero and keeps account data available on provider errors", async () => {
      state.shop.mockResolvedValue({ nodes: [null] });
      expect((await operationsCustomerPurchases([a]))[a].state).toBe(
        "unavailable",
      );
      state.shop.mockResolvedValue({
        customers: {
          nodes: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      });
      expect((await operationsCustomerPurchases([c]))[c]).toEqual({
        state: "unavailable",
        amountPaise: null,
        orders: null,
        currency: null,
        phone: null,
      });
      state.shop.mockRejectedValue(Error("fixture provider unavailable"));
      await expect(operationsCustomerPurchases([a])).rejects.toThrow(
        "could not be confirmed",
      );
      expect(
        (await operationsCustomerAccounts("Alice", 0)).customers,
      ).toHaveLength(1);
    });
    it("uses an exact email match for an unlinked account without attaching a Shopify customer", async () => {
      state.shop.mockResolvedValue({
        customers: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: "gid://shopify/Customer/3",
              defaultEmailAddress: { emailAddress: "new@example.test" },
              defaultPhoneNumber: { phoneNumber: "+44 7700 900123" },
              amountSpent: { amount: "250.00", currencyCode: "INR" },
              numberOfOrders: "1",
            },
            {
              id: "gid://shopify/Customer/999",
              defaultEmailAddress: { emailAddress: "other@example.test" },
              defaultPhoneNumber: { phoneNumber: "+1 202 555 0100" },
              amountSpent: { amount: "9999.00", currencyCode: "INR" },
              numberOfOrders: "9",
            },
          ],
        },
      });
      const before = await snapshot();
      expect((await operationsCustomerPurchases([c]))[c]).toMatchObject({
        state: "confirmed",
        amountPaise: 25000,
        orders: 1,
        phone: "+447700900123",
      });
      expect(await snapshot()).toBe(before);
    });
    it("does not select a contact from conflicting, invalid or incomplete customer records", async () => {
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email) VALUES('gid://shopify/Customer/3','alice@example.test')`;
      const node = (id: string, phone: string) => ({
        __typename: "Customer",
        id,
        amountSpent: { amount: "10.00", currencyCode: "INR" },
        numberOfOrders: "1",
        defaultPhoneNumber: { phoneNumber: phone },
      });
      const before = await snapshot();
      for (const second of [
        node("gid://shopify/Customer/3", "+44 7700 900123"),
        node("gid://shopify/Customer/3", "invalid saved contact"),
        null,
      ]) {
        state.shop.mockResolvedValue({
          nodes: [node(wa, "+919876543210"), second],
        });
        expect((await operationsCustomerPurchases([a]))[a].phone).toBeNull();
      }
      state.shop.mockResolvedValue({
        nodes: [
          node(wa, "+919876543210"),
          node("gid://shopify/Customer/3", "98765 43210"),
        ],
      });
      expect((await operationsCustomerPurchases([a]))[a].phone).toBe(
        "+919876543210",
      );
      expect(await snapshot()).toBe(before);
    });
    it("uses an own-name default-address phone when the primary phone is empty", async () => {
      const node = {
        __typename: "Customer",
        id: wa,
        displayName: "Alice Example",
        amountSpent: { amount: "1234.56", currencyCode: "INR" },
        numberOfOrders: "7",
        defaultPhoneNumber: null,
        defaultAddress: {
          firstName: " Alice ",
          lastName: "EXAMPLE",
          phone: "98765 43210",
          countryCodeV2: "IN",
        },
      };
      const before = await snapshot();
      state.shop.mockResolvedValue({ nodes: [node] });
      expect((await operationsCustomerPurchases([a]))[a].phone).toBe(
        "+919876543210",
      );
      state.shop.mockResolvedValue({
        nodes: [
          { ...node, defaultPhoneNumber: { phoneNumber: "+44 7700 900123" } },
        ],
      });
      expect((await operationsCustomerPurchases([a]))[a].phone).toBe(
        "+447700900123",
      );
      expect(await snapshot()).toBe(before);
    });
    it("accepts a matching surname initial and Indian trunk prefix without borrowing another customer's contact", async () => {
      const base = {
        __typename: "Customer",
        id: wa,
        displayName: "Alice Example",
        amountSpent: { amount: "100.00", currencyCode: "INR" },
        numberOfOrders: "1",
        defaultPhoneNumber: null,
      };
      for (const lastName of ["Example", "E."]) {
        state.shop.mockResolvedValue({
          nodes: [
            {
              ...base,
              defaultAddress: {
                firstName: "Alice",
                lastName,
                phone: "09876543210",
                countryCodeV2: "IN",
              },
            },
          ],
        });
        expect((await operationsCustomerPurchases([a]))[a].phone).toBe(
          "+919876543210",
        );
      }
      for (const [firstName, lastName] of [
        ["Alice", "Elsewhere"],
        ["A.", "Example"],
        ["Bob", "E."],
      ]) {
        state.shop.mockResolvedValue({
          nodes: [
            {
              ...base,
              defaultAddress: {
                firstName,
                lastName,
                phone: "09876543210",
                countryCodeV2: "IN",
              },
            },
          ],
        });
        expect((await operationsCustomerPurchases([a]))[a].phone).toBeNull();
      }
    });
    it("does not substitute another recipient's address phone or infer India for foreign addresses", async () => {
      const node = {
        __typename: "Customer",
        id: wa,
        displayName: "Alice Example",
        amountSpent: { amount: "100.00", currencyCode: "INR" },
        numberOfOrders: "1",
        defaultPhoneNumber: null,
      };
      for (const address of [
        {
          firstName: "Bob",
          lastName: "Example",
          phone: "9876543210",
          countryCodeV2: "IN",
        },
        {
          firstName: null,
          lastName: null,
          phone: "9876543210",
          countryCodeV2: "IN",
        },
        {
          firstName: "Alice",
          lastName: "Example",
          phone: "7700900123",
          countryCodeV2: "GB",
        },
      ]) {
        state.shop.mockResolvedValue({
          nodes: [{ ...node, defaultAddress: address }],
        });
        expect((await operationsCustomerPurchases([a]))[a].phone).toBeNull();
      }
      state.shop.mockResolvedValue({
        nodes: [
          {
            ...node,
            defaultAddress: {
              firstName: "Alice",
              lastName: "Example",
              phone: "+44 7700 900123",
              countryCodeV2: "GB",
            },
          },
        ],
      });
      expect((await operationsCustomerPurchases([a]))[a].phone).toBe(
        "+447700900123",
      );
    });
    it("does not report a partial or mixed-currency purchase sum as a confirmed total", async () => {
      await sql`INSERT INTO gyvft_reward_wallets(customer_id,email) VALUES('gid://shopify/Customer/3','alice@example.test')`;
      state.shop.mockResolvedValue({
        nodes: [
          {
            __typename: "Customer",
            id: wa,
            amountSpent: { amount: "10.00", currencyCode: "INR" },
            numberOfOrders: "1",
          },
          {
            __typename: "Customer",
            id: "gid://shopify/Customer/3",
            amountSpent: { amount: "10.00", currencyCode: "USD" },
            numberOfOrders: "1",
          },
        ],
      });
      expect((await operationsCustomerPurchases([a]))[a].state).toBe(
        "unavailable",
      );
    });
    it("does not contact Shopify for a sample account", async () => {
      await sql`INSERT INTO gyvft_customer_accounts(id,email,password_hash) VALUES(${demoAccountIds[0]},'sample-fixture@example.test','sample-fixture')`;
      const result = await operationsCustomerPurchases([demoAccountIds[0]]);
      expect(result[demoAccountIds[0]].state).toBe("sample");
      expect(state.shop).not.toHaveBeenCalled();
    });
    it("exposes the paged customer table only to Operations and rejects unbounded purchase requests", async () => {
      const req = (body: unknown, secret = "ops-rewards-fixture-only") =>
        new Request("https://www.gyvft.com/api/operations/requests", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-setup-secret": secret,
          },
          body: JSON.stringify(body),
        });
      expect(
        (await accountsPost(req({ op: "customer_accounts" }, "wrong"))).status,
      ).toBe(401);
      expect(
        (
          await accountsPost(
            req({
              op: "customer_accounts",
              sort: "name;DELETE FROM gyvft_customer_accounts",
            }),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await accountsPost(
            req({
              op: "customer_purchases",
              accountIds: Array.from({ length: 26 }, () => a),
            }),
          )
        ).status,
      ).toBe(400);
      const response = await accountsPost(
        req({ op: "customer_accounts", query: "Alice", page: 0 }),
      );
      expect(response.status).toBe(200);
      expect((await response.json()).customers[0].id).toBe(a);
    });
    it("protects every new rewards read and validates pagination before accessing private records", async () => {
      const req = (body: unknown, secret = "ops-rewards-fixture-only") =>
        new Request("https://www.gyvft.com/api/operations/rewards", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-setup-secret": secret,
          },
          body: JSON.stringify(body),
        });
      expect(
        (await rewardsPost(req({ op: "customers" }, "wrong"))).status,
      ).toBe(401);
      expect(
        (await rewardsPost(req({ op: "sources", customerId: wa }, "wrong")))
          .status,
      ).toBe(401);
      expect(
        (
          await rewardsPost(
            req({
              op: "sources",
              customerId: wa,
              before: { at: "not-a-date", id: "bad" },
            }),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await rewardsPost(
            req({
              op: "activity",
              customerId: wa,
              before: "9999999999999999999",
            }),
          )
        ).status,
      ).toBe(400);
      const response = await rewardsPost(req({ op: "customer", target }));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect((await response.json()).result.customer.email).toBe(
        "alice@example.test",
      );
    });
  },
);

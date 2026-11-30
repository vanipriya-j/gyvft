import { test, expect } from "@playwright/test";
const account = "11111111-1111-4111-8111-111111111111",
  wallet = "gid://shopify/Customer/1";
const customer = {
  id: account,
  email: "alice@example.test",
  name: "Alice Example",
  is_active: true,
  gifts: 2,
  open_requests: 2,
  delivered: 1,
  verified_paid_paise: 400000,
  setup_pending: true,
  setup_email_state: null,
  wallets: 1,
  rewards_available: 65,
  rewards_pending: 1,
  rewards_reserved: 10,
  reward_update_due: false,
  reward_target: { kind: "wallet", id: wallet },
};
const person = {
  key: "wallet:" + wallet,
  target: customer.reward_target,
  name: customer.name,
  email: customer.email,
  accountEmail: customer.email,
  accountId: account,
  isActive: true,
  walletId: wallet,
  verified: false,
  balances: {
    earned: 100,
    available: 65,
    pending: 1,
    reserved: 10,
    spent: 20,
    expired: 5,
    debt: 0,
    updateDue: false,
    lastCalculatedAt: "2026-11-30T00:00:00Z",
  },
};
const overview = {
  ok: true,
  installed: true,
  settings: { enabled: false, collection_id: null },
  totals: { orders: 3, review: 1, historical: 0 },
  wallets: { wallets: 1, verified: 0 },
  liability: { points: 65, reserved: 10 },
  review: [],
  uncertain: [],
  imports: [],
};
const code = {
  id: "22222222-2222-4222-8222-222222222222",
  kind: "points",
  code: "GYVFTR-FICTIONAL",
  points: 20,
  minimumPaise: 8000,
  state: "redeemed",
  createdAt: "2026-11-29T00:00:00Z",
  expiresAt: "2026-11-30T00:00:00Z",
  checkedAt: "2026-11-29T01:00:00Z",
  orderId: "gid://shopify/Order/123",
};
for (const width of [390, 1007, 1440])
  test(`customer table and complete rewards history at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const actions: string[] = [];
    await page.route("**/api/operations/requests", (route) => {
      const body = route.request().postDataJSON();
      actions.push(body.op);
      expect(route.request().headers()["x-setup-secret"]).toBe(
        "fictional-operator-secret",
      );
      if (body.op === "customer_gifts") {
        expect(body.accountId).toBe(account);
        return route.fulfill({
          json: {
            ok: true,
            gifts: [
              {
                id: "44444444-4444-4444-8444-444444444444",
                title: "Alice’s welcome gift",
                stage: 3,
                kind: "project",
              },
            ],
            hasMore: false,
          },
        });
      }
      if (body.op === "customer_accounts")
        return route.fulfill({
          json: {
            ok: true,
            customers: [customer],
            hasMore: false,
            rewardsInstalled: true,
          },
        });
      if (body.op === "customer_purchases")
        return route.fulfill({
          json: {
            ok: true,
            purchases: {
              [account]: {
                state: "confirmed",
                amountPaise: 123456,
                orders: 7,
                currency: "INR",
              },
            },
          },
        });
      return route.fulfill({
        json: { ok: true, requests: [], snapshot: null },
      });
    });
    await page.route("**/api/operations/rewards", (route) => {
      const body = route.request().postDataJSON();
      actions.push(body.op);
      if (body.op === "adjustment_status")
        return route.fulfill({
          json: { ok: true, result: { installed: true } },
        });
      if (body.op === "adjustment_preview")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              token: "fictional-preview-token",
              before: 65,
              after: 75,
              change: 10,
              reserved: 10,
              expiresAt: new Date(Date.now() + 600000).toISOString(),
            },
          },
        });
      if (body.op === "adjustment_apply")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              message: "Points added. The reason is saved in rewards activity.",
              before: 65,
              after: 75,
              change: 10,
              replayed: false,
            },
          },
        });
      if (body.op === "customer")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              customer: person,
              awaitingApproval: 1,
              activity: {
                entries: [
                  {
                    id: "3",
                    kind: "redeem",
                    points: -20,
                    detail: "Shopify confirmed coupon use",
                    reference: code.id,
                    createdAt: code.checkedAt,
                    couponCode: code.code,
                    orderId: code.orderId,
                  },
                ],
                next: "3",
              },
              coupons: {
                entries: [code],
                next: { at: code.createdAt, id: code.id },
              },
            },
          },
        });
      if (body.op === "activity")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              entries: [
                {
                  id: "2",
                  kind: "earn",
                  points: 100,
                  detail: "Older earned points",
                  reference: "gid://shopify/Order/122",
                  createdAt: code.createdAt,
                  couponCode: null,
                  orderId: null,
                },
              ],
              next: null,
            },
          },
        });
      if (body.op === "coupons")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              entries: [
                {
                  ...code,
                  id: "33333333-3333-4333-8333-333333333333",
                  code: "GYVFTR-RESERVED",
                  state: "uncertain",
                  orderId: null,
                },
              ],
              next: null,
            },
          },
        });
      return route.fulfill({ json: overview });
    });
    await page.goto("/operations/customers");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-operator-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const table = page.getByRole("table", {
      name: "Customer accounts, purchase totals, rewards, gifts and open requests",
    });
    await expect(table).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add customer", exact: true }),
    ).toBeVisible();
    if (width > 760) await expect(table).toContainText("₹1,234.56");
    await expect(table).not.toContainText("₹4,000.00");
    await expect(
      table.getByRole("button", { name: "65", exact: true }),
    ).toBeVisible();
    await expect(
      table.getByRole("button", { name: "View rewards", exact: true }),
    ).toHaveCount(0);
    const row = table.locator("tbody tr").first();
    expect((await row.boundingBox())!.height).toBeLessThan(90);
    for (const name of ["WhatsApp introduction", "WhatsApp signup"]) {
      const control = table.getByRole("button", { name, exact: true });
      await expect(control).toBeInViewport();
      const bounds = (await control.boundingBox())!;
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: `/tmp/gyvft-customers-${width}.png` });
    await table
      .getByRole("button", { name: "Alice Example", exact: true })
      .click();
    await expect(page.getByText("₹4,000.00", { exact: true })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Customer sections" })
      .getByRole("button", { name: "Gifts", exact: true })
      .click();
    await expect(
      page.getByText("Alice’s welcome gift", { exact: true }),
    ).toBeVisible();

    await page
      .getByRole("navigation", { name: "Customer sections" })
      .getByRole("button", { name: "Rewards", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Alice Example", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Coupons & redemption history" }),
    ).toBeVisible();
    await expect(
      page.getByText("Wallet email verification is pending.", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Load more activity" }).click();
    await expect(page.getByText("Older earned points")).toBeVisible();
    await page.getByRole("button", { name: "Load more coupons" }).click();
    await expect(
      page.getByText("GYVFTR-RESERVED", { exact: true }),
    ).toBeVisible();
    expect(actions).not.toContain("adjustment_apply");
    const adjustment = page.getByRole("region", {
      name: "Adjust customer points",
    });
    await adjustment.getByLabel("Points", { exact: true }).fill("10");
    await adjustment
      .getByLabel("Reason", { exact: true })
      .fill("Owner reviewed the balance");
    await adjustment.getByRole("button", { name: "Preview change" }).click();
    await expect(adjustment).toContainText("75");
    await adjustment
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    expect(actions).not.toContain("adjustment_apply");
    await adjustment.getByRole("button", { name: "Preview change" }).click();
    await expect(
      adjustment.getByRole("button", { name: "Apply adjustment", exact: true }),
    ).toBeVisible();
    await adjustment.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/gyvft-point-review-${width}.png` });
    await adjustment
      .getByRole("button", { name: "Apply adjustment", exact: true })
      .click();
    await expect(adjustment.getByRole("status")).toContainText("Points added.");
    expect(actions.filter((a) => a === "adjustment_apply")).toHaveLength(1);
    expect(actions).not.toContain("send_setup_email");
    expect(actions).not.toContain("sync");
    expect(actions).not.toContain("reconcile");
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  });
test("unavailable purchase totals stay unconfirmed and can be retried", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/api/operations/requests", (route) => {
    const body = route.request().postDataJSON();
    if (body.op === "customer_accounts")
      return route.fulfill({
        json: {
          ok: true,
          customers: [customer],
          hasMore: false,
          rewardsInstalled: true,
        },
      });
    if (body.op === "customer_purchases")
      return ++attempts === 1
        ? route.fulfill({
            status: 503,
            json: { ok: false, message: "Purchase check unavailable" },
          })
        : route.fulfill({
            json: {
              ok: true,
              purchases: {
                [account]: {
                  state: "confirmed",
                  amountPaise: 123456,
                  orders: 7,
                  currency: "INR",
                },
              },
            },
          });
    return route.fulfill({ json: { ok: true, requests: [], snapshot: null } });
  });
  await page.goto("/operations/customers");
  await page
    .getByLabel("Operator secret", { exact: true })
    .fill("fictional-operator-secret");
  await page.getByRole("button", { name: "Open customer desk" }).click();
  await expect(page.getByText("Not confirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry purchase totals" }).click();
  await expect(
    page.getByRole("table", {
      name: "Customer accounts, purchase totals, rewards, gifts and open requests",
    }),
  ).toContainText("₹1,234.56");
  expect(attempts).toBe(2);
});
test("live read endpoints reject anonymous customer and wallet inspection", async ({
  request,
}) => {
  for (const [url, data] of [
    ["/api/operations/requests", { op: "customer_accounts" }],
    [
      "/api/operations/rewards",
      { op: "customer", target: customer.reward_target },
    ],
  ] as const) {
    const response = await request.post(url, { data });
    expect(response.status()).toBe(401);
    expect(await response.text()).not.toContain("alice@example.test");
  }
});

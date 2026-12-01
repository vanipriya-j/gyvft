import { test, expect } from "@playwright/test";
const account = "11111111-1111-4111-8111-111111111111",
  wallet = "gid://shopify/Customer/1",
  orderId = "gid://shopify/Order/9000000000001";
const customer = {
  id: account,
  email: "review@example.test",
  name: "Review Customer",
  is_active: true,
  gifts: 0,
  open_requests: 0,
  delivered: 0,
  verified_paid_paise: 0,
  setup_pending: false,
  setup_email_state: null,
  wallets: 1,
  rewards_available: 0,
  rewards_pending: 0,
  rewards_reserved: 0,
  reward_update_due: false,
  reward_target: { kind: "wallet", id: wallet },
};
const balances = {
  earned: 0,
  available: 0,
  pending: 0,
  reserved: 0,
  spent: 0,
  expired: 0,
  debt: 0,
  updateDue: false,
  lastCalculatedAt: null,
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
  verified: true,
  balances,
};
const source = {
  id: orderId,
  manual: false,
  createdAt: "2026-10-16T06:27:00Z",
  eligiblePaise: null,
  earned: 0,
  expected: 0,
  carryInPaise: 0,
  carryOutPaise: 0,
  status: "Needs review",
  canReview: true,
  reason: "Confirm retail classification and merchandise amount",
  availableAt: "2026-10-30T06:27:00Z",
  expiresAt: null,
  used: 0,
  reserved: 0,
  expired: 0,
  removed: 0,
};
for (const width of [390, 1007])
  test(`operator can review one retail order and then enable a separate manual adjustment at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const commands: Record<string, unknown>[] = [];
    let applied = false,
      manualInstalled = false;
    await page.route("**/api/operations/requests", (route) => {
      const b = route.request().postDataJSON();
      return route.fulfill({
        json:
          b.op === "customer_accounts"
            ? {
                ok: true,
                customers: [
                  { ...customer, rewards_available: applied ? 20 : 0 },
                ],
                hasMore: false,
                rewardsInstalled: true,
              }
            : b.op === "customer_purchases"
              ? {
                  ok: true,
                  purchases: {
                    [account]: {
                      state: "confirmed",
                      amountPaise: 110000,
                      orders: 1,
                      currency: "INR",
                    },
                  },
                }
              : { ok: true, requests: [] },
      });
    });
    await page.route("**/api/operations/rewards", (route) => {
      const b = route.request().postDataJSON();
      commands.push(b);
      if (b.op === "customer")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              customer: {
                ...person,
                balances: {
                  ...balances,
                  earned: applied ? 20 : 0,
                  available: applied ? 20 : 0,
                },
              },
              awaitingApproval: applied ? 0 : 1,
              activity: { entries: [], next: null },
              coupons: { entries: [], next: null },
              explanation: {
                orderCount: 1,
                orderEarned: applied ? 20 : 0,
                manualAdded: 0,
                removed: 0,
                expectedOrderPoints: applied ? 20 : 0,
                reasons: applied
                  ? []
                  : ["1 order needs review before it can earn points."],
                lastOrderSyncAt: null,
                programmeEnabled: false,
                paisePerPoint: 5000,
                holdDays: 14,
                sources: {
                  entries: [
                    applied
                      ? {
                          ...source,
                          eligiblePaise: 104762,
                          earned: 20,
                          expected: 20,
                          status: "Credited",
                          canReview: false,
                          reason:
                            "Retail approved · Paid retail invoice confirmed",
                        }
                      : source,
                  ],
                  next: null,
                },
              },
            },
          },
        });
      if (b.op === "adjustment_status")
        return route.fulfill({
          json: { ok: true, result: { installed: manualInstalled } },
        });
      if (b.op === "adjustment_setup") {
        manualInstalled = true;
        return route.fulfill({
          json: { ok: true, result: { installed: true } },
        });
      }
      if (b.op === "order_review_details")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              orderId,
              customerId: wallet,
              name: "#DEMO-001",
              source: "shopify_draft_order",
              paymentStatus: "PAID",
              providerHash: "a".repeat(64),
              policyReason:
                "Confirm retail classification and merchandise amount",
              blocked: false,
              complete: true,
              originalPaise: 115000,
              discountPaise: 5000,
              includedTaxPaise: 5238,
              candidatePaise: 104762,
              availableAt: source.availableAt,
              authorised: false,
              reviewed: false,
              ratePaise: 5000,
              lines: [
                {
                  title: "Mayura Pencil Pouch",
                  quantity: 5,
                  originalPaise: 57500,
                },
                {
                  title: "Varanams Pencil Pouch",
                  quantity: 5,
                  originalPaise: 57500,
                },
              ],
            },
          },
        });
      if (b.op === "order_review_preview")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              token: "fictional-signed-preview",
              beforeAvailable: 0,
              afterAvailable: 20,
              beforePending: 0,
              afterPending: 0,
              earnedChange: 20,
              debt: 0,
              decision: "retail",
              eligiblePaise: 104762,
              availableAt: source.availableAt,
            },
          },
        });
      if (b.op === "order_review_apply") {
        expect(b.confirm).toBe(true);
        applied = true;
        return route.fulfill({
          json: {
            ok: true,
            result: {
              message:
                "Order approved and allocated. Its points follow the payment hold and expiry rules.",
              alreadyApplied: false,
              points: 20,
            },
          },
        });
      }
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto("/operations/customers");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-operator-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await page
      .getByRole("button", { name: "Review Customer", exact: true })
      .click();
    await page
      .getByRole("navigation", { name: "Customer sections" })
      .getByRole("button", { name: "Rewards", exact: true })
      .click();
    const breakdown = page.getByRole("region", {
      name: "How points were calculated",
    });
    await expect(breakdown).toContainText("Awaiting review");
    await expect(breakdown).not.toContainText("₹0.00");
    await breakdown
      .getByRole("button", { name: "Review order", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("#DEMO-001");
    await expect(dialog).toContainText("₹1,047.62");
    await expect(
      dialog.getByLabel("Confirmed eligible merchandise (₹)"),
    ).toHaveValue("1047.62");
    await dialog
      .getByLabel("Reason / evidence reference")
      .fill("Paid retail invoice confirmed");
    await dialog
      .getByRole("button", { name: "Preview review", exact: true })
      .click();
    await expect(dialog).toContainText("0 → 20");
    expect(commands.some((c) => c.op === "order_review_apply")).toBe(false);
    await dialog.screenshot({ path: `/tmp/gyvft-order-review-${width}.png` });
    await dialog.getByRole("button", { name: "Cancel preview" }).click();
    expect(applied).toBe(false);
    await dialog
      .getByRole("button", { name: "Preview review", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Approve & allocate order", exact: true })
      .click();
    await expect(
      dialog
        .getByRole("status")
        .filter({ hasText: "Order approved and allocated." }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await expect(breakdown).toContainText("Credited");
    await expect(
      breakdown.getByRole("button", { name: "Review order", exact: true }),
    ).toBeHidden();
    const manual = page.getByRole("region", { name: "Adjust customer points" });
    await expect(manual).toContainText("One-time setup");
    await expect(
      manual.getByRole("button", { name: "Enable manual adjustments" }),
    ).toBeDisabled();
    await manual.getByRole("checkbox").check();
    await manual
      .getByRole("button", { name: "Enable manual adjustments" })
      .click();
    await expect(manual.getByLabel("Action", { exact: true })).toBeVisible();
    await expect(manual.getByLabel("Points", { exact: true })).toBeVisible();
    expect(commands.some((c) => c.op === "adjustment_apply")).toBe(false);
    expect(commands.filter((c) => c.op === "order_review_apply")).toHaveLength(
      1,
    );
    expect(errors).toEqual([]);
  });

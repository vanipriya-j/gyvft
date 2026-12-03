import { test, expect } from "@playwright/test";
const keep = "11111111-1111-4111-8111-111111111111",
  duplicate = "22222222-2222-4222-8222-222222222222";
const customer = {
  id: keep,
  name: "Fictional Customer",
  email: "correct@example.test",
  is_active: true,
  gifts: 0,
  open_requests: 0,
  delivered: 0,
  verified_paid_paise: 0,
  setup_pending: false,
  setup_email_state: null,
  wallets: 1,
  rewards_available: 65,
  rewards_pending: 1,
  rewards_reserved: 10,
  reward_update_due: false,
  reward_target: { kind: "wallet", id: "gid://shopify/Customer/41" },
};
for (const width of [390, 1440])
  test(`duplicate merge requires review and preserves an uncertain retry at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const commands: Record<string, unknown>[] = [];
    let merged = false,
      attempts = 0;
    await page.route("**/api/operations/requests", (route) => {
      const body = route.request().postDataJSON();
      return route.fulfill({
        json:
          body.op === "customer_accounts"
            ? {
                ok: true,
                customers: [customer],
                hasMore: false,
                rewardsInstalled: true,
                purchases: {
                  [keep]: {
                    state: "confirmed",
                    amountPaise: 500000,
                    orders: 2,
                    currency: "INR",
                  },
                },
              }
            : { ok: true, snapshot: {} },
      });
    });
    await page.route("**/api/operations/intake", (route) => {
      const body = route.request().postDataJSON();
      commands.push(body);
      if (body.op === "customers")
        return route.fulfill({
          json: {
            ok: true,
            customers: [
              customer,
              {
                id: duplicate,
                name: "Fictional Customer duplicate",
                email: "mistyped@example.test",
                is_active: true,
              },
            ],
          },
        });
      if (body.op === "merge_preview")
        return route.fulfill({
          json: {
            ok: true,
            preview: {
              keep: { id: keep, name: customer.name, email: customer.email },
              duplicate: {
                id: duplicate,
                name: "Fictional Customer duplicate",
                email: "mistyped@example.test",
              },
              projects: 1,
              invitations: 1,
              heldNotifications: 1,
              wallet: {
                id: "gid://shopify/Customer/41",
                available: 65,
                reserved: 10,
                spent: 20,
              },
              reverifyRewards: true,
              blockers: [],
              token: "fictional-encrypted-preview-token",
            },
          },
        });
      if (body.op === "merge_apply") {
        attempts++;
        if (attempts === 1)
          return route.fulfill({
            status: 503,
            json: {
              ok: false,
              message: "Could not confirm. Retry this same merge.",
            },
          });
        merged = true;
        return route.fulfill({
          json: {
            ok: true,
            merged: true,
            replayed: true,
            reverifyRewards: true,
            message: "Accounts merged. Recorded rewards are preserved.",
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
      .getByRole("button", { name: "Fictional Customer", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Merge duplicate account", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Merge duplicate account" });
    await expect(panel).toContainText("correct@example.test");
    await panel.getByLabel("Duplicate name or email").fill("Fictional");
    await panel.getByRole("button", { name: "Find", exact: true }).click();
    await panel.getByRole("radio", { name: /mistyped@example.test/ }).check();
    await panel.getByRole("button", { name: "Preview merge" }).click();
    await expect(panel).toContainText("65 available");
    await expect(panel).toContainText("Pause 1 unsent customer updates");
    const apply = panel.getByRole("button", {
      name: "Confirm merge",
      exact: true,
    });
    await expect(apply).toBeDisabled();
    expect(commands.some((c) => c.op === "merge_apply")).toBe(false);
    await page.screenshot({
      path: `/tmp/gyvft-customer-merge-${width}.png`,
      fullPage: true,
    });
    await panel
      .getByRole("checkbox", {
        name: /These accounts belong to the same person/,
      })
      .check();
    await apply.click();
    await expect(panel.getByRole("status")).toContainText(
      "Retry this same merge",
    );
    await apply.click();
    await expect(panel.getByRole("status")).toContainText("Accounts merged");
    expect(commands.filter((c) => c.op === "merge_apply")[1]).toEqual(
      commands.filter((c) => c.op === "merge_apply")[0],
    );
    expect(merged).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

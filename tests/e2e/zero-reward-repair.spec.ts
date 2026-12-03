import { test, expect } from "@playwright/test";
const accounts = Array.from({ length: 4 }, (_, n) => ({
  accountId: `${n + 1}1111111-1111-4111-8111-111111111111`,
  name: `Fictional customer ${n + 1}`,
  email: `zero-${n + 1}@example.test`,
}));
for (const width of [390, 1440])
  test(`zero repair previews, explains holds and retries only unapplied accounts at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/operations/requests", (r) =>
      r.fulfill({ json: { ok: true, requests: [] } }),
    );
    const applies: Record<string, unknown>[] = [],
      ids: string[] = [];
    let pendingAttempts = 0;
    await page.route("**/api/operations/rewards", async (route) => {
      const b = route.request().postDataJSON();
      expect(route.request().headers()["x-setup-secret"]).toBe(
        "fictional-zero-repair-secret",
      );
      if (b.op === "status")
        return route.fulfill({
          json: {
            ok: true,
            installed: true,
            settings: { enabled: true },
            totals: { orders: 200, review: 30, historical: 36 },
            wallets: { wallets: 70, verified: 5 },
            review: [],
            uncertain: [],
            imports: [],
          },
        });
      if (b.op === "customers")
        return route.fulfill({
          json: { ok: true, result: { customers: [], hasMore: false } },
        });
      if (b.op === "zero_customers")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              customers: b.after ? accounts.slice(2) : accounts.slice(0, 2),
              after: b.after ? null : accounts[1].accountId,
            },
          },
        });
      if (b.op === "zero_preview") {
        ids.push(b.accountId);
        const n = accounts.findIndex((a) => a.accountId === b.accountId);
        if (n === 3)
          return route.fulfill({
            status: 409,
            json: {
              ok: false,
              message: "Conflicting native identities; nothing changed.",
            },
          });
        return route.fulfill({
          json: {
            ok: true,
            result: {
              ...accounts[n],
              reasons:
                n === 1
                  ? ["5 points are pending under the 14-day payment hold."]
                  : n === 2
                    ? ["1 order needs retail evidence review."]
                    : [],
              preview: {
                id: accounts[n].accountId,
                fingerprint: "a".repeat(64),
                customer: {
                  shopifyCustomerId: `gid://shopify/Customer/${n + 1}`,
                  email: accounts[n].email,
                  name: accounts[n].name,
                },
                account: "preserve",
                orders: 1,
                points: n === 0 ? 20 : 0,
                pendingPoints: n === 1 ? 5 : 0,
                enabled: true,
                review: [],
                excluded: 0,
                repair: {
                  accountId: b.accountId,
                  available: n === 0 ? 20 : 0,
                  pending: n === 1 ? 5 : 0,
                  actionable: n < 2,
                  reasons: [],
                },
              },
            },
          },
        });
      }
      if (b.op === "zero_apply") {
        applies.push(b);
        if (b.accountId === accounts[1].accountId && pendingAttempts++ === 0)
          return route.fulfill({
            status: 503,
            json: {
              ok: false,
              message: "Response unconfirmed; retry the same repair.",
            },
          });
        return route.fulfill({
          json: {
            ok: true,
            result: {
              alreadyApplied: false,
              points: b.accountId === accounts[0].accountId ? 20 : 0,
            },
          },
        });
      }
      throw Error(`Unexpected command ${b.op}`);
    });
    await page.goto("/operations/rewards");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-zero-repair-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const panel = page.getByRole("region", { name: "Zero-balance repair" });
    await panel.getByRole("button", { name: "Check zero balances" }).click();
    await expect(panel.getByRole("status")).toContainText(
      "4 zero-balance accounts checked. 2 have eligible repairs",
    );
    expect(ids).toEqual(accounts.map((a) => a.accountId));
    expect(applies).toEqual([]);
    const apply = panel.getByRole("button", { name: "Apply eligible repairs" });
    await expect(apply).toBeDisabled();
    await panel.getByRole("checkbox").check();
    await apply.click();
    await expect(panel.getByRole("status")).toContainText(
      "1 accounts saved, 1 need retry or review",
    );
    await apply.click();
    await expect(panel.getByRole("status")).toContainText("2 accounts saved");
    expect(applies.map((a) => a.accountId)).toEqual([
      accounts[0].accountId,
      accounts[1].accountId,
      accounts[1].accountId,
    ]);
    expect(applies[1]).toEqual(applies[2]);
    expect(applies.every((a) => a.confirm === true)).toBe(true);
    const pending = panel
      .getByRole("listitem")
      .filter({ hasText: accounts[1].email });
    await pending.locator("summary").click();
    await expect(pending).toContainText("14-day payment hold");
    await expect(panel).toContainText("1 order needs retail evidence review");
    await expect(panel).toContainText("Conflicting native identities");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

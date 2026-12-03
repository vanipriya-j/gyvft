import { test, expect } from "@playwright/test";
const customers = [
  {
    shopifyCustomerId: "gid://shopify/Customer/42",
    email: "first@example.test",
    name: "First customer",
  },
  {
    shopifyCustomerId: "gid://shopify/Customer/43",
    email: "second@example.test",
    name: "Second customer",
  },
  ...Array.from({ length: 48 }, (_, index) => ({
    shopifyCustomerId: `gid://shopify/Customer/${44 + index}`,
    email: `selected-${index + 3}@example.test`,
    name: `Selected customer ${index + 3}`,
  })),
];
for (const width of [390, 1440])
  test(`customer test review and retry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let secondAttempt = 0;
    const applied: string[] = [];
    await page.route("**/api/operations/customer-pilot", async (route) => {
      const body = route.request().postDataJSON();
      expect(route.request().headers()["x-setup-secret"]).toBe(
        "local-fictional-secret",
      );
      if (body.op === "status")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              enabled: false,
              collection: "gid://shopify/Collection/1",
            },
          },
        });
      if (body.op === "prepared") {
        const from = body.after ? 2 : 0,
          to = body.after ? 50 : 2;
        return route.fulfill({
          json: {
            ok: true,
            result: {
              batchId: "outreach-next-50-2026-12-03",
              total: 50,
              matches: customers.slice(from, to).map((customer, index) => ({
                rank: from + index + 1,
                customer,
              })),
              more: !body.after,
              after: body.after ? null : "page-2",
            },
          },
        });
      }
      if (body.op === "preview")
        return route.fulfill({
          json: {
            ok: true,
            result: {
              id: body.customer.shopifyCustomerId.endsWith("42")
                ? "11111111-1111-4111-8111-111111111111"
                : "22222222-2222-4222-8222-222222222222",
              fingerprint: "a".repeat(64),
              customer: body.customer,
              account: "create",
              orders: 2,
              points: 20,
              pendingPoints: 5,
              review: [
                {
                  id: "gid://shopify/Order/1",
                  reason: "Retail classification needs review",
                },
              ],
              excluded: 0,
              enabled: false,
            },
          },
        });
      applied.push(body.customer.email);
      if (
        body.customer.email === "second@example.test" &&
        secondAttempt++ === 0
      )
        return route.fulfill({
          status: 503,
          json: {
            ok: false,
            message: "Fictional lost response: retry the same apply.",
          },
        });
      return route.fulfill({
        json: {
          ok: true,
          result: { createdAccount: true, points: 20, alreadyApplied: false },
        },
      });
    });
    await page.goto("/setup/customer-pilot");
    await page
      .getByLabel("Operations setup secret")
      .fill("local-fictional-secret");
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await page
      .getByRole("button", {
        name: "Check prepared 50 customers",
      })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Check passed. Each test transaction was rolled back",
    );
    await expect(
      page.getByRole("button", { name: "Apply reviewed customers & rewards" }),
    ).toBeDisabled();
    await expect(page.locator("caption")).toContainText(
      "1000 proposed available points",
    );
    await page.getByRole("checkbox").check();
    await page
      .getByRole("button", { name: "Apply reviewed customers & rewards" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Fictional lost response",
    );
    await page
      .getByRole("button", { name: "Apply reviewed customers & rewards" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Selected customers saved",
    );
    expect(applied).toEqual([
      customers[0].email,
      customers[1].email,
      ...customers.slice(1).map((c) => c.email),
    ]);
    await expect(
      page.getByRole("button", { name: "Apply reviewed customers & rewards" }),
    ).toBeDisabled();
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("real unauthenticated production-build endpoint rejects writes", async ({
  request,
}) => {
  const response = await request.post("/api/operations/customer-pilot", {
    data: { op: "status" },
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const prepared = await request.post("/api/operations/customer-pilot", {
    data: { op: "prepared" },
  });
  expect(prepared.status()).toBe(401);
  expect(await prepared.text()).not.toContain("matches");
});

test("incomplete prepared batch cannot progress to an account or reward apply", async ({
  page,
}) => {
  const operations: string[] = [];
  await page.route("**/api/operations/customer-pilot", async (route) => {
    const body = route.request().postDataJSON();
    operations.push(body.op);
    return route.fulfill({
      json: {
        ok: true,
        result:
          body.op === "status"
            ? {}
            : {
                batchId: "outreach-next-50-2026-12-03",
                total: 50,
                matches: customers
                  .slice(0, 49)
                  .map((customer, index) => ({ rank: index + 1, customer })),
                more: false,
                after: null,
              },
      },
    });
  });
  await page.goto("/setup/customer-pilot");
  await page
    .getByLabel("Operations setup secret")
    .fill("local-fictional-secret");
  await page
    .getByRole("button", { name: "Check prepared 50 customers" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Only 49 of the prepared 50",
  );
  await expect(
    page.getByRole("button", { name: "Apply reviewed customers & rewards" }),
  ).toHaveCount(0);
  expect(operations).toEqual(["status", "prepared"]);
});

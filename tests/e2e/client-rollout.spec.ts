import { test, expect } from "@playwright/test";
for (const width of [360, 1440])
  test(`one batch import, saved retry and missing-contact list at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 950 });
    let begun = false,
      scan = 0,
      applied = false,
      failed = false;
    const commands: string[] = [];
    const status = () => ({
      installed: begun,
      enabled: begun,
      cronConfigured: true,
      scanAfter: scan === 1 ? "page-two" : null,
      scanComplete: scan === 2,
      policy: { businessHoldPaise: 2500000 },
      counts: begun
        ? {
            total: scan === 2 ? 2 : scan,
            imported: applied ? 1 : 0,
            held: scan === 2 ? 1 : 0,
            remaining: scan === 2 && !applied ? 1 : 0,
            errors: 0,
            missing_email: 1,
            missing_phone: 1,
            available: 0,
            pending: applied ? 22 : 0,
          }
        : null,
    });
    const contact = {
      customer_id: "gid://shopify/Customer/42",
      name: "Fixture Customer",
      email: "",
      phone: null,
      flags: ["missing_email", "missing_phone"],
      state: "imported",
      last_error: null,
      result: {
        available: 0,
        pending: 22,
        orders: 1,
        noPurchase: false,
        heldOrders: [],
      },
    };
    await page.route("**/api/operations/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/team/session"))
        return route.fulfill({ status: 401, json: { ok: false } });
      const body = route.request().postDataJSON() || {};
      if (path.endsWith("/rewards")) {
        commands.push(body.op);
        if (body.op === "rollout_begin") {
          expect(body.confirm).toBe(true);
          begun = true;
          return route.fulfill({ json: { ok: true, result: status() } });
        }
        if (body.op === "rollout_status")
          return route.fulfill({ json: { ok: true, result: status() } });
        if (body.op === "rollout_scan") {
          expect(body.after).toBe(scan === 0 ? null : "page-two");
          scan++;
          return route.fulfill({
            json: {
              ok: true,
              result: {
                after: scan === 1 ? "page-two" : null,
                more: scan === 1,
                processed: 1,
              },
            },
          });
        }
        if (body.op === "rollout_process") {
          if (!failed) {
            failed = true;
            return route.fulfill({
              status: 503,
              json: { ok: false, message: "Fictional interrupted batch." },
            });
          }
          applied = true;
          return route.fulfill({ json: { ok: true, result: status() } });
        }
        if (body.op === "rollout_report")
          return route.fulfill({
            json: {
              ok: true,
              result: {
                rows: applied && body.filter === "contacts" ? [contact] : [],
                after: null,
              },
            },
          });
        if (body.op === "customers")
          return route.fulfill({
            json: {
              ok: true,
              result: { customers: [], total: 0, hasMore: false },
            },
          });
        if (body.op === "zero_customers")
          return route.fulfill({
            json: { ok: true, result: { customers: [], after: null } },
          });
        return route.fulfill({
          json: {
            ok: true,
            installed: true,
            settings: { enabled: false },
            totals: {},
            wallets: {},
            liability: {},
            review: [],
            uncertain: [],
            imports: [],
          },
        });
      }
      return route.fulfill({
        json: { ok: true, requests: [], snapshot: {}, shopifyConfigured: true },
      });
    });
    await page.goto("/operations/rewards", { waitUntil: "domcontentloaded" });
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-rollout-operator-only");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const panel = page.locator("#client-import");
    await expect(panel).toBeVisible();
    await panel
      .getByRole("button", { name: "Import all clients & points", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText(
      "Fictional interrupted batch",
    );
    expect(scan).toBe(2);
    expect(applied).toBe(false);
    await panel
      .getByRole("button", { name: "Resume / retry remaining", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText("Import complete");
    await expect(panel).toContainText("22 pending");
    await expect(panel).toContainText("Email missing");
    const downloadPromise = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Export list" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("gyvft-clients-contacts.csv");
    expect(commands.filter((c) => c === "rollout_scan")).toHaveLength(2);
    expect(commands.filter((c) => c === "rollout_process")).toHaveLength(2);
    expect(commands).not.toContain("apply");
    expect(commands).not.toContain("send_setup_email");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

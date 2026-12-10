import { test, expect } from "@playwright/test";
for (const width of [360, 1440])
  test(`preview, enable and pause automatic invitations at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 950 });
    let enabled = false,
      processed = 0;
    const commands: string[] = [];
    const status = () => ({
      installed: enabled,
      ready: true,
      enabled,
      cronConfigured: true,
      mailConfigured: true,
      dailyLimit: 50,
      audienceLimit: 2,
      frozen: enabled,
      counts:
        enabled || processed
          ? {
              queued: 2 - processed,
              sent: processed,
              delivered: 0,
              opened: 0,
              clicked: 0,
              activated: 0,
              skipped: 0,
              held: 0,
              used_today: processed,
            }
          : null,
      rows: [],
    });
    await page.route("**/api/operations/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/team/session"))
        return route.fulfill({ status: 401, json: { ok: false } });
      const b = route.request().postDataJSON() || {};
      if (path.endsWith("/rewards")) {
        commands.push(b.op);
        if (b.op === "invitation_status")
          return route.fulfill({ json: { ok: true, result: status() } });
        if (b.op === "invitation_preview") {
          expect(b.input).toEqual({ dailyLimit: 50, audienceLimit: 2 });
          return route.fulfill({
            json: {
              ok: true,
              result: {
                ready: true,
                eligible: 2,
                customers: [
                  {
                    name: "Fictional Customer",
                    email: "fictional@example.test",
                  },
                ],
                email: {
                  subject: "Your GYVFT is ready.",
                  html: "<p>Choose your own password to set up GYVFT.</p>",
                  text: "Set up GYVFT",
                },
              },
            },
          });
        }
        if (b.op === "invitation_enable") {
          expect(b.confirm).toBe(true);
          enabled = true;
          return route.fulfill({ json: { ok: true, result: status() } });
        }
        if (b.op === "invitation_process") {
          processed++;
          return route.fulfill({
            json: {
              ok: true,
              result: { ...status(), processed: 1, more: processed < 2 },
            },
          });
        }
        if (b.op === "invitation_pause") {
          enabled = false;
          return route.fulfill({ json: { ok: true, result: status() } });
        }
        if (b.op === "rollout_status")
          return route.fulfill({
            json: {
              ok: true,
              result: {
                installed: true,
                enabled: true,
                cronConfigured: true,
                scanComplete: true,
                counts: null,
              },
            },
          });
        if (b.op === "rollout_report")
          return route.fulfill({
            json: { ok: true, result: { rows: [], after: null } },
          });
        if (b.op === "zero_customers")
          return route.fulfill({
            json: { ok: true, result: { customers: [], after: null } },
          });
        if (b.op === "customers")
          return route.fulfill({
            json: {
              ok: true,
              result: { customers: [], total: 0, hasMore: false },
            },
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
      .fill("fixture-invitation-operator-only");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const panel = page.locator("#automatic-invitations");
    await panel.locator("summary").first().click();
    await expect(
      panel.getByRole("button", { name: "Preview invitations" }),
    ).toBeVisible();
    expect(commands).not.toContain("invitation_enable");
    expect(commands).not.toContain("invitation_process");
    await panel.getByLabel("Audience size (total)").fill("2");
    await panel
      .getByRole("button", { name: "Preview invitations", exact: true })
      .click();
    await expect(panel).toContainText("2 eligible customers");
    await panel.getByText("Review invitation email", { exact: true }).click();
    await expect(panel.locator("iframe")).toBeVisible();
    await panel
      .getByRole("button", { name: "Enable & send invitations", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText(
      "Automatic invitations are enabled",
    );
    expect(commands.filter((c) => c === "invitation_enable")).toHaveLength(1);
    expect(commands.filter((c) => c === "invitation_process")).toHaveLength(2);
    await panel.getByLabel("Audience size (total)").fill("");
    await expect(
      panel.getByRole("button", {
        name: "Resume automatic invitations",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(commands.filter((c) => c === "invitation_enable")).toHaveLength(1);
    await panel.getByLabel("Audience size (total)").fill("2");
    await panel
      .getByRole("button", { name: "Pause automation", exact: true })
      .click();
    await expect(panel.getByRole("status")).toContainText("Automation paused");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

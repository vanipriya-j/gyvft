import { test, expect } from "@playwright/test";
import { newYearCampaign } from "../../src/lib/campaigns/model";
import { campaignEmail } from "../../src/lib/campaigns/email";
for (const width of [390, 1440])
  test(`campaign setup, preview and scheduling stay explicit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const commands: Record<string, unknown>[] = [];
    let installed = false,
      scheduled = false;
    await page.route("**/api/operations/requests", (r) =>
      r.fulfill({ json: { ok: true, requests: [], snapshot: {} } }),
    );
    await page.route("**/api/operations/campaigns", (route) => {
      const d = route.request().postDataJSON();
      commands.push(d);
      if (d.op === "setup") installed = true;
      if (d.op === "schedule") scheduled = true;
      const campaign = {
        id: newYearCampaign.id,
        name: newYearCampaign.name,
        points: 50,
        scheduled_at: newYearCampaign.scheduledAt,
        audience_cutoff: newYearCampaign.audienceCutoff,
        state: "scheduled",
        accounts: 0,
        credited: 0,
        awaiting_connection: 0,
        sent: 0,
        delivered: 0,
        opened: 0,
        clicked: 0,
        used_points: 0,
        attention: 0,
        mail_issues: 0,
      };
      return route.fulfill({
        json: {
          ok: true,
          result:
            d.op === "preview"
              ? {
                  accounts: 20,
                  totalPoints: 1000,
                  email: campaignEmail(
                    newYearCampaign,
                    "https://www.gyvft.com",
                    "2028-01-01T03:35:00Z",
                  ),
                }
              : {
                  installed,
                  campaigns: scheduled ? [campaign] : [],
                  selected: scheduled ? campaign.id : null,
                  recipients: [],
                  mailConfigured: true,
                  cronConfigured: true,
                },
        },
      });
    });
    await page.goto("/operations/campaigns");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-operator-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await expect(
      page.getByRole("heading", { name: "Campaigns", exact: true }),
    ).toBeVisible();
    const enable = page.getByRole("button", {
      name: "Enable campaigns",
      exact: true,
    });
    await expect(enable).toBeDisabled();
    await page
      .getByRole("checkbox", { name: "I approve adding campaign storage." })
      .check();
    await enable.click();
    expect(commands.filter((c) => c.op === "setup")).toHaveLength(1);
    expect(
      commands.some((c) => c.op === "schedule" || c.op === "recover"),
    ).toBe(false);
    await page
      .getByRole("button", { name: "Review New Year campaign" })
      .click();
    await expect(page.getByLabel("Bonus points per account")).toHaveValue("50");
    await page
      .getByRole("button", { name: "Preview audience & email" })
      .click();
    await expect(
      page.getByText("20 accounts today · 1,000 points"),
    ).toBeVisible();
    const schedule = page.getByRole("button", {
      name: "Schedule campaign",
      exact: true,
    });
    await expect(schedule).toBeDisabled();
    await expect(
      page.frameLocator("iframe").getByText("50 bonus points are yours"),
    ).toBeVisible();
    await page.locator("iframe").scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page
          .frameLocator("iframe")
          .locator('img[alt="Aarla"]')
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await page
      .locator("iframe")
      .screenshot({ path: `/tmp/gyvft-campaign-email-frame-${width}.png` });
    await page.screenshot({
      path: `/tmp/gyvft-campaign-preview-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("checkbox", {
        name: /Schedule this message and 50 points once/,
      })
      .check();
    await schedule.click();
    expect(commands.find((c) => c.op === "schedule")).toMatchObject({
      input: { ...newYearCampaign },
      confirm: true,
    });
    await expect(
      page.getByRole("heading", { name: "New Year 2027", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Cancel before it starts" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `/tmp/gyvft-campaign-report-${width}.png`,
      fullPage: true,
    });
  });

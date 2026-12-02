import { test, expect } from "@playwright/test";
const account = "f5c9dffe-b63d-4c83-bcf8-93a364d47225";
for (const width of [390, 1440])
  test(`onboarding tiles filter, highlight, reset pagination and combine search at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const requests: Record<string, unknown>[] = [];
    const row = (name: string) => ({
      id: name,
      email: name.toLowerCase() + "@example.test",
      name,
      source: null,
      readyAt: null,
      firstLoginAt: null,
      firstActionAt: null,
      firstAction: null,
      invited: true,
      deliveryProblem: false,
      invitationFailed: false,
      messages: [],
    });
    await page.route("**/api/operations/requests", (route) => {
      const d = route.request().postDataJSON();
      requests.push(d);
      if (d.op !== "onboarding_report")
        return route.fulfill({ json: { ok: true, requests: [] } });
      let rows =
        d.filter === "clicked"
          ? []
          : d.filter === "opened"
            ? [row("Alice")]
            : d.page === 1
              ? [row("Bob")]
              : [row("Alice"), row("Bob")];
      if (d.query)
        rows = rows.filter((r) =>
          r.name.toLowerCase().includes(d.query.toLowerCase()),
        );
      return route.fulfill({
        json: {
          ok: true,
          report: {
            installed: true,
            webhookConfigured: true,
            rows,
            hasMore: (!d.filter || d.filter === "all") && d.page === 0,
            totals: {
              prepared: 2,
              invited: 2,
              delivered: 1,
              opened: 1,
              clicked: 0,
              activated: 0,
              signedIn: 0,
              acted: 0,
              bounced: 0,
              selfSignup: 0,
            },
          },
        },
      });
    });
    await page.goto("/operations/analytics");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("local-fictional-operator-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const section = page.getByRole("region", {
      name: "Invitations and onboarding",
    });
    const table = section.getByRole("table");
    const all = section.getByRole("button", {
      name: "Accounts in cohort",
      exact: true,
    });
    const opened = section.getByRole("button", {
      name: "Open reported",
      exact: true,
    });
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await section.getByRole("button", { name: "Next customers" }).click();
    await expect(section).toContainText("Page 2");
    await opened.click();
    await expect(opened).toHaveAttribute("aria-pressed", "true");
    await expect(all).toHaveAttribute("aria-pressed", "false");
    await expect(table.getByText("Alice", { exact: true })).toBeVisible();
    await expect(table.getByText("Bob", { exact: true })).toHaveCount(0);
    await expect(section).toContainText("Page 1");
    expect(
      requests.filter((r) => r.op === "onboarding_report").at(-1),
    ).toMatchObject({ filter: "opened", page: 0 });
    await expect(opened).not.toHaveCSS("border-color", "rgba(0, 0, 0, 0)");
    await opened.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(table.getByText("Bob", { exact: true })).toBeVisible();
    await section
      .getByRole("button", { name: "Click reported", exact: true })
      .click();
    await expect(table).toContainText("No matching customers.");
    await expect(all).toContainText("2");
    await all.click();
    await opened.focus();
    await page.keyboard.press("Enter");
    await section.getByLabel("Find invited customer").fill("Bob");
    await section
      .getByRole("button", { name: "Find customer", exact: true })
      .click();
    await expect(table).toContainText("No matching customers.");
    expect(
      requests.filter((r) => r.op === "onboarding_report").at(-1),
    ).toMatchObject({ filter: "opened", query: "Bob", page: 0 });
    await page.screenshot({
      path: `/tmp/gyvft-onboarding-filter-${width}.png`,
      fullPage: true,
    });
    expect(
      requests.some((r) =>
        ["send_setup_email", "recover_welcome_emails"].includes(String(r.op)),
      ),
    ).toBe(false);
  });
for (const width of [390, 1440])
  test(`onboarding drop-off and message status at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const actions: string[] = [];
    await page.route("**/api/operations/requests", (route) => {
      const data = route.request().postDataJSON();
      actions.push(data.op);
      if (data.op === "onboarding_report")
        return route.fulfill({
          json: {
            ok: true,
            report: {
              installed: true,
              webhookConfigured: true,
              hasMore: false,
              totals: {
                prepared: 20,
                invited: 20,
                delivered: 18,
                opened: 12,
                clicked: 8,
                activated: 6,
                signedIn: 5,
                acted: 3,
                bounced: 2,
                selfSignup: 1,
              },
              rows: [
                {
                  id: account,
                  email: "alice@example.test",
                  name: "Alice",
                  source: null,
                  readyAt: null,
                  firstLoginAt: null,
                  firstAction: null,
                  firstActionAt: null,
                  invited: true,
                  deliveryProblem: false,
                  invitationFailed: false,
                  messages: [
                    {
                      id: account,
                      kind: "invitation",
                      state: "accepted",
                      createdAt: "2026-11-30T06:00:00Z",
                      acceptedAt: "2026-11-30T06:00:00Z",
                      deliveredAt: "2026-11-30T06:01:00Z",
                      openedAt: "2026-11-30T06:02:00Z",
                      clickedAt: "2026-11-30T06:03:00Z",
                      bouncedAt: null,
                      complainedAt: null,
                      suppressedAt: null,
                      failedAt: null,
                      attempts: 1,
                    },
                  ],
                },
              ],
            },
          },
        });
      if (data.op === "conversion_report")
        return route.fulfill({
          status: 503,
          json: {
            ok: false,
            message:
              "Gift report is not part of this fictional onboarding test.",
          },
        });
      return route.fulfill({
        json: { ok: true, requests: [], snapshot: null },
      });
    });
    await page.goto("/operations/analytics");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("local-fictional-operator-secret");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await expect(
      page.getByRole("heading", { name: "Invitations & onboarding" }),
    ).toBeVisible();
    const section = page.getByRole("region", {
      name: "Invitations and onboarding",
    });
    await expect(section).toContainText("Click reported · setup pending");
    await page.getByText("1 emails · view status", { exact: true }).click();
    await expect(section).toContainText("Delivered 30 Nov");
    await expect(section).toContainText("privacy tools");
    expect(actions).not.toContain("recover_welcome_emails");
    expect(actions).not.toContain("send_setup_email");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: `/tmp/gyvft-onboarding-${width}.png`,
      fullPage: true,
    });
  });
test("onboarding setup requires status and explicit approval before applying only its own SQL", async ({
  page,
}) => {
  const actions: string[] = [];
  const file = "20261130000001_customer_onboarding.sql";
  await page.route("**/api/setup", (route) => {
    const data = route.request().postDataJSON();
    actions.push(data.action);
    return route.fulfill({
      json: {
        ok: true,
        migrations: [
          {
            id: "20261114000001_customer_accounts.sql",
            appliedAt: "2026-11-30T00:00:00Z",
          },
          {
            id: "20261124000003_operations_intake.sql",
            appliedAt: "2026-11-30T00:00:00Z",
          },
          {
            id: file,
            appliedAt:
              data.action === "onboarding-migrate"
                ? "2026-11-30T00:00:00Z"
                : null,
          },
        ],
        applied: data.action === "onboarding-migrate" ? [file] : [],
      },
    });
  });
  await page.goto("/setup/onboarding");
  await page
    .getByLabel("Setup / Operations secret")
    .fill("fictional-operator-secret");
  await page.getByRole("button", { name: "Check status" }).click();
  const apply = page.getByRole("button", {
    name: "Apply Welcome emails and tracking update",
  });
  await expect(apply).toBeDisabled();
  await page.getByRole("checkbox").check();
  await apply.click();
  await expect(page.getByRole("status")).toContainText(
    "No emails were sent by setup.",
  );
  expect(actions).toEqual(["onboarding-status", "onboarding-migrate"]);
});
test("anonymous onboarding reports and unsigned delivery callbacks are rejected", async ({
  request,
}) => {
  expect(
    (
      await request.post("/api/operations/requests", {
        data: { op: "onboarding_report" },
      })
    ).status(),
  ).toBe(401);
  expect([400, 503]).toContain(
    (
      await request.post("/api/webhooks/resend", {
        data: { type: "email.delivered" },
      })
    ).status(),
  );
});

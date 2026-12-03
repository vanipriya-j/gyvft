import { test, expect } from "@playwright/test";
const owner = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "owner-fixture",
  name: "Owner fixture",
  role: "owner",
  kind: "user",
};
const kalai = {
  id: "22222222-2222-4222-8222-222222222222",
  username: "kalai",
  name: "Kalai",
  role: "operator",
  kind: "user",
};
const sadhik = {
  id: "33333333-3333-4333-8333-333333333333",
  username: "sadhik",
  name: "Sadhik",
  role: "operator",
  kind: "user",
};
const team = [owner, kalai, sadhik].map((u) => ({
  ...u,
  is_active: true,
  setup_pending: u.role !== "owner",
  last_login_at: null,
}));
for (const width of [390, 1440])
  test(`owner provisions two username-only teammates and can inspect person-filtered activity at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let enabled = false;
    const commands: Record<string, unknown>[] = [],
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/operations/auth", (r) =>
      r.fulfill({
        json: {
          ok: true,
          installed: enabled,
          needsOwnerSetup: !enabled,
          actor: enabled ? owner : null,
        },
      }),
    );
    await page.route("**/api/operations/team", async (route) => {
      const b = route.request().postDataJSON();
      commands.push(b);
      if (b.op === "bootstrap") {
        expect(route.request().headers()["x-setup-secret"]).toBe(
          "fixture-recovery-secret",
        );
        expect(b.staff).toEqual([
          { username: "kalai", name: "Kalai" },
          { username: "sadhik", name: "Sadhik" },
        ]);
        enabled = true;
        return route.fulfill({
          json: {
            ok: true,
            actor: owner,
            prepared: [kalai, sadhik].map((u, n) => ({
              ...u,
              setupUrl: `https://www.gyvft.com/operations/activate#token=${String(n + 1).repeat(43)}`,
            })),
          },
        });
      }
      if (b.op === "status")
        return route.fulfill({
          json: {
            ok: true,
            installed: true,
            needsOwnerSetup: false,
            users: team,
          },
        });
      if (b.op === "activity")
        return route.fulfill({
          json: {
            ok: true,
            result: [
              {
                id: "44444444-4444-4444-8444-444444444444",
                user_id: kalai.id,
                actor_name: kalai.name,
                actor_username: kalai.username,
                actor_type: "user",
                area: "rewards",
                operation: "zero_apply",
                targets: { accountId: "55555555-5555-4555-8555-555555555555" },
                summary: { points: 25 },
                outcome: "completed",
                created_at: "2026-12-03T08:30:00Z",
              },
            ],
          },
        });
      throw Error(`Unexpected team action ${b.op}`);
    });
    await page.goto("/operations/team?users=kalai,sadhik");
    await page
      .getByLabel("Owner recovery secret", { exact: true })
      .fill("fixture-recovery-secret");
    await page.getByLabel("Your name", { exact: true }).fill("Owner fixture");
    await page.getByLabel("Your owner username").fill("owner-fixture");
    await page
      .getByLabel("Your password", { exact: true })
      .fill("A private owner password 2026");
    await page
      .getByLabel("Confirm your password")
      .fill("A private owner password 2026");
    await page.getByRole("checkbox").check();
    await page
      .getByRole("button", { name: "Enable access & create accounts" })
      .click();
    await expect(
      page.getByRole("table", { name: "Operations team accounts" }),
    ).toBeVisible();
    await expect(page.getByLabel("Setup link for Kalai")).toHaveValue(
      /\/operations\/activate#token=/,
    );
    await expect(page.getByLabel("Setup link for Sadhik")).toHaveValue(
      /\/operations\/activate#token=/,
    );
    expect(commands.filter((c) => c.op === "bootstrap")).toHaveLength(1);
    expect(JSON.stringify(commands[0])).not.toContain("email");
    await page
      .getByRole("combobox", { name: "Person", exact: true })
      .selectOption(kalai.id);
    await expect
      .poll(() => commands.filter((c) => c.op === "activity").at(-1)?.userId)
      .toBe(kalai.id);
    const activity = page.getByRole("table", {
      name: "Operations activity log",
    });
    await expect(activity).toContainText("Kalai");
    await expect(activity).toContainText("zero apply");
    await activity.getByText("View record").click();
    await expect(activity).toContainText("points: 25");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
for (const activate of [false, true])
  test(`staff ${activate ? "activation" : "login"} opens the desk under their own username without owner controls`, async ({
    page,
  }) => {
    let signedIn = false;
    const identity = activate ? sadhik : kalai,
      commands: Record<string, unknown>[] = [];
    await page.route("**/api/operations/auth", async (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: {
            ok: true,
            installed: true,
            needsOwnerSetup: false,
            actor: signedIn ? identity : null,
          },
        });
      const b = route.request().postDataJSON();
      commands.push(b);
      expect(route.request().headers()["x-setup-secret"]).toBeUndefined();
      if (activate) expect(b.token).toBe("T".repeat(43));
      else expect(b.username).toBe("kalai");
      signedIn = true;
      return route.fulfill({ json: { ok: true, actor: identity } });
    });
    await page.route("**/api/operations/requests", (r) =>
      r.fulfill({
        json: {
          ok: true,
          snapshot: {},
          requests: [],
          shopifyConfigured: false,
        },
      }),
    );
    await page.route("**/api/operations/rewards", (r) =>
      r.fulfill({
        json:
          r.request().postDataJSON().op === "status"
            ? {
                ok: true,
                installed: true,
                settings: { enabled: true },
                totals: { orders: 0, review: 0, historical: 0 },
                wallets: { wallets: 0, verified: 0 },
                review: [],
                uncertain: [],
                imports: [],
              }
            : { ok: true, result: { customers: [], hasMore: false } },
      }),
    );
    await page.goto(
      activate
        ? "/operations/activate?next=%2Foperations%2Frewards#token=" +
            "T".repeat(43)
        : "/operations/login?next=%2Foperations%2Frewards",
    );
    if (activate) {
      await expect(page).not.toHaveURL(/token=/);
      await page
        .getByLabel("New password", { exact: true })
        .fill("A private office password 2026");
      await page
        .getByLabel("Confirm password")
        .fill("A private office password 2026");
    } else {
      await page.getByLabel("Username", { exact: true }).fill("kalai");
      await page
        .getByLabel("Password", { exact: true })
        .fill("A private office password 2026");
    }
    await page
      .getByRole("button", {
        name: activate ? "Set password & open Operations" : "Sign in",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/operations\/rewards$/);
    await expect(
      page.getByText(`${identity.name} · ${identity.username}`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Rewards", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Check zero balances" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Team & activity" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Programme settings" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Preview opening allocation" }),
    ).toHaveCount(0);
    expect(commands).toHaveLength(1);
  });

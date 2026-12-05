import { test, expect } from "@playwright/test";
const customer = {
  id: "6cb6d4c5-2367-4778-b8a6-4d5abc24863d",
  name: "Alice",
  email: "alice@example.test",
  is_active: true,
  gifts: 0,
  open_requests: 0,
  delivered: 0,
  verified_paid_paise: 0,
  setup_pending: true,
  setup_email_state: "sent",
  wallets: 0,
  rewards_available: 0,
  rewards_pending: 0,
  rewards_reserved: 0,
  reward_update_due: false,
  reward_target: null,
};
for (const width of [390, 1440]) {
  test(`a failed email keeps all contact actions inline and retries the same invitation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const sends: Record<string, unknown>[] = [];
    await page.route("**/api/operations/requests", (route) => {
      const d = route.request().postDataJSON();
      return route.fulfill({
        json:
          d.op === "customer_accounts"
            ? {
                ok: true,
                customers: [
                  {
                    ...customer,
                    setup_email_state: sends.length ? "failed" : null,
                    setup_email_request_id: sends[0]?.request_id,
                  },
                ],
                hasMore: false,
                rewardsInstalled: true,
              }
            : d.op === "customer_purchases"
              ? { ok: true, purchases: {} }
              : { ok: true, requests: [] },
      });
    });
    await page.route("**/api/operations/intake", (route) => {
      const d = route.request().postDataJSON();
      sends.push(d);
      return route.fulfill({
        json:
          sends.length === 1
            ? {
                ok: true,
                state: "failed",
                message:
                  "Resend’s daily sending allowance has been reached. Retry after the allowance resets.",
                failure_code: "EMAIL_DAILY_QUOTA",
                reference: d.request_id,
              }
            : {
                ok: true,
                state: "sent",
                message: "Setup email accepted by provider.",
              },
      });
    });
    await page.goto("/operations/customers");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await page
      .getByRole("button", { name: "Send setup email", exact: true })
      .click();
    const error = page.locator("details.ops-contact-status");
    await expect(error).toBeVisible();
    const controls = [
      page.getByRole("button", { name: "WhatsApp introduction", exact: true }),
      page.getByRole("button", { name: "Send setup email", exact: true }),
      page.getByRole("button", { name: "WhatsApp signup", exact: true }),
    ];
    const boxes = await Promise.all(
      controls.map((control) => control.boundingBox()),
    );
    expect(
      Math.max(...boxes.map((b) => b!.y)) - Math.min(...boxes.map((b) => b!.y)),
    ).toBeLessThan(3);
    expect((await error.boundingBox())!.y).toBeGreaterThan(
      boxes[2]!.y + boxes[2]!.height,
    );
    await error.locator("summary").click();
    await expect(error).toContainText("daily sending allowance");
    await expect(error).toContainText("EMAIL_DAILY_QUOTA");
    await page.screenshot({ path: `/tmp/gyvft-email-failure-${width}.png` });
    await page.reload();
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await page
      .getByRole("button", { name: "Send setup email", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Setup email accepted", exact: true }),
    ).toBeDisabled();
    expect(sends).toHaveLength(2);
    expect(sends[0]).toEqual(sends[1]);
    await expect(error).toHaveCount(0);
  });
  test(`two separate WhatsApp messages can be reviewed and handed off at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => {
      (window as unknown as { outreachUrl: string }).outreachUrl = "";
      window.open = ((url?: string | URL) => {
        (window as unknown as { outreachUrl: string }).outreachUrl =
          String(url);
        return null;
      }) as typeof window.open;
    });
    const actions: string[] = [];
    const invitations: Record<string, unknown>[] = [];
    await page.route("**/api/operations/intake", async (route) => {
      const d = route.request().postDataJSON();
      invitations.push(d);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return route.fulfill({
        json: {
          ok: true,
          state: "sent",
          message: "Setup email accepted by provider.",
        },
      });
    });
    await page.route("**/api/operations/requests", (route) => {
      const d = route.request().postDataJSON();
      actions.push(d.op);
      return route.fulfill({
        json:
          d.op === "customer_accounts"
            ? {
                ok: true,
                customers: [customer],
                hasMore: false,
                rewardsInstalled: true,
              }
            : d.op === "customer_purchases"
              ? {
                  ok: true,
                  purchases: {
                    [customer.id]: {
                      state: "unavailable",
                      amountPaise: null,
                      orders: null,
                      currency: null,
                      phone: "+919876543210",
                    },
                  },
                }
              : { ok: true, requests: [] },
      });
    });
    await page.goto("/operations/customers");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const contactButtons = [
      page.getByRole("button", { name: "WhatsApp introduction", exact: true }),
      page.getByRole("button", { name: "Send setup email", exact: true }),
      page.getByRole("button", { name: "WhatsApp signup", exact: true }),
    ];
    const boxes = [];
    for (const contact of contactButtons) {
      await expect(contact).toBeVisible();
      boxes.push((await contact.boundingBox())!);
    }
    expect(
      Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y)),
    ).toBeLessThan(3);
    expect(boxes[2].x).toBeGreaterThan(boxes[1].x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "WhatsApp introduction", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("textbox", { name: "Message", exact: true }),
    ).toHaveValue(/I’d love for you to try it/);
    await expect(
      dialog.getByLabel("WhatsApp number", { exact: true }),
    ).toHaveValue("+919876543210");
    await page.screenshot({ path: `/tmp/gyvft-whatsapp-${width}.png` });
    await dialog
      .getByRole("button", { name: "Open WhatsApp", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    let url = new URL(
      await page.evaluate(
        () => (window as unknown as { outreachUrl: string }).outreachUrl,
      ),
    );
    expect(url.hostname).toBe("api.whatsapp.com");
    expect(url.pathname).toBe("/send");
    expect(url.searchParams.get("phone")).toBe("919876543210");
    expect(url.searchParams.get("text")).toContain("Hello Alice!");
    expect(url.searchParams.get("text")).toContain("💛\n\n");
    expect(url.searchParams.get("text")).toContain("🎁 Aarla Rewards");
    expect(url.searchParams.get("text")).toContain("✨ One place");
    expect(url.searchParams.get("text")).not.toContain("\uFFFD");
    await page
      .getByRole("button", { name: "WhatsApp signup", exact: true })
      .click();
    await expect(
      dialog.getByRole("textbox", { name: "Message", exact: true }),
    ).toHaveValue(/alice@example.test/);
    await expect(
      dialog.getByRole("textbox", { name: "Message", exact: true }),
    ).not.toHaveValue(/mode=signup/);
    await expect(
      dialog.getByLabel("WhatsApp number", { exact: true }),
    ).toHaveValue("+919876543210");
    await dialog
      .getByRole("button", { name: "Open WhatsApp", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    url = new URL(
      await page.evaluate(
        () => (window as unknown as { outreachUrl: string }).outreachUrl,
      ),
    );
    expect(url.searchParams.get("phone")).toBe("919876543210");
    expect(url.searchParams.get("text")).toContain("seven days");
    expect(url.searchParams.get("text")).toContain("🎁\n\n");
    // An operator can override the saved contact for one message; reopening resets it.
    await page
      .getByRole("button", { name: "WhatsApp signup", exact: true })
      .click();
    await dialog
      .getByLabel("WhatsApp number", { exact: true })
      .fill("+44 7700 900123");
    await dialog
      .getByRole("button", { name: "Open WhatsApp", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    url = new URL(
      await page.evaluate(
        () => (window as unknown as { outreachUrl: string }).outreachUrl,
      ),
    );
    expect(url.searchParams.get("phone")).toBe("447700900123");
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    await page
      .getByRole("button", { name: "WhatsApp introduction", exact: true })
      .click();
    await expect(
      dialog.getByLabel("WhatsApp number", { exact: true }),
    ).toHaveValue("+919876543210");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(actions).not.toContain("send_setup_email");
    expect(actions).not.toContain("recover_welcome_emails");
    expect(actions).not.toContain("email_reports_connect");
    expect(invitations).toHaveLength(0);
    await page
      .getByRole("region", { name: "Customer details", exact: true })
      .getByRole("button", { name: "Customers", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Send setup email", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Setup email accepted", exact: true }),
    ).toBeDisabled();
    expect(invitations).toHaveLength(1);
    expect(invitations[0]).toMatchObject({
      op: "send_setup_email",
      account_id: customer.id,
    });
    expect(invitations[0].request_id).toMatch(/^[\da-f-]{36}$/);
    expect(errors).toEqual([]);
  });
  test(`email reporting is connected from Operations without infrastructure steps at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let installed = false,
      connected = false,
      attempts = 0;
    const status = () => ({
      storageInstalled: installed,
      onboardingInstalled: true,
      version: connected ? 1 : 0,
      connected,
      credentialAvailable: true,
      readable: true,
      checkedAt: null,
      lastEvent: null,
      openClickAvailable: true,
      busy: false,
    });
    await page.route("**/api/operations/requests", (route) => {
      const d = route.request().postDataJSON();
      if (d.op === "email_reports_status")
        return route.fulfill({ json: { ok: true, settings: status() } });
      if (d.op === "email_reports_connect") {
        if (!attempts) expect(d.approve_storage).toBe(true);
        installed = true;
        attempts++;
        if (attempts === 1)
          return route.fulfill({
            status: 403,
            json: {
              ok: false,
              message:
                "This email key cannot manage delivery reports. Add a Resend key with Full access in this panel; no Vercel change is needed.",
            },
          });
        expect(d.api_key).toBe("re_fictional_management_key");
        connected = true;
        return route.fulfill({
          json: {
            ok: true,
            settings: status(),
            message:
              "Email delivery reports are connected. No customer email was sent.",
          },
        });
      }
      return route.fulfill({ json: { ok: true, requests: [] } });
    });
    await page.goto("/operations/settings");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    const panel = page.getByRole("region", {
      name: "Email reporting connection",
    });
    const connect = panel.getByRole("button", {
      name: "Connect email reporting",
      exact: true,
    });
    await expect(connect).toBeDisabled();
    await panel.getByRole("checkbox").check();
    await connect.click();
    await expect(panel.getByLabel("Resend key · Full access")).toBeVisible();
    await panel
      .getByLabel("Resend key · Full access")
      .fill("re_fictional_management_key");
    await connect.click();
    await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
    await expect(panel.getByRole("status")).toContainText(
      "No customer email was sent",
    );
    await expect(panel.getByLabel("Resend key · Full access")).toHaveValue("");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: `/tmp/gyvft-email-settings-${width}.png`,
      fullPage: true,
    });
  });
}
for (const edited of [false, true])
  test(`a late contact lookup ${edited ? "preserves an operator edit" : "fills an open preview"}`, async ({
    page,
  }) => {
    let release: (() => void) | undefined;
    const lookup = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/operations/requests", async (route) => {
      const d = route.request().postDataJSON();
      if (d.op === "customer_accounts")
        return route.fulfill({
          json: {
            ok: true,
            customers: [customer],
            hasMore: false,
            rewardsInstalled: true,
          },
        });
      if (d.op === "customer_purchases") {
        await lookup;
        return route.fulfill({
          json: {
            ok: true,
            purchases: {
              [customer.id]: {
                state: "confirmed",
                amountPaise: 50000,
                orders: 1,
                currency: "INR",
                phone: "+919876543210",
              },
            },
          },
        });
      }
      return route.fulfill({ json: { ok: true, requests: [] } });
    });
    await page.goto("/operations/customers");
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
    await page
      .getByRole("button", { name: "WhatsApp introduction", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: "Open WhatsApp", exact: true }),
    ).toBeDisabled();
    if (edited)
      await dialog
        .getByLabel("WhatsApp number", { exact: true })
        .fill("+447700900123");
    release!();
    await expect(
      dialog.getByText("Loading the customer’s saved number…"),
    ).toHaveCount(0);
    await expect(
      dialog.getByLabel("WhatsApp number", { exact: true }),
    ).toHaveValue(edited ? "+447700900123" : "+919876543210");
    await expect(
      dialog.getByRole("button", { name: "Open WhatsApp", exact: true }),
    ).toBeEnabled();
  });
test("old onboarding page links into Operations and contains no infrastructure instructions", async ({
  page,
}) => {
  await page.goto("/setup/onboarding");
  await expect(
    page.getByRole("link", { name: "Open email reporting settings" }),
  ).toHaveAttribute("href", "/operations/settings#email-reports");
  await expect(
    page.getByText("Connect email delivery reports", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("RESEND_WEBHOOK_SECRET", { exact: false }),
  ).toHaveCount(0);
});
test("WhatsApp sent ticks require confirmation, survive reload and preserve retry identity", async ({
  page,
}) => {
  const markedAt = "2026-12-02T08:00:00.000Z";
  let confirmed = false;
  const attempts: Record<string, unknown>[] = [];
  await page.addInitScript(() => {
    window.open = (() => null) as typeof window.open;
  });
  await page.route("**/api/operations/requests", async (route) => {
    const body = route.request().postDataJSON();
    if (body.op === "customer_accounts")
      return route.fulfill({
        json: {
          ok: true,
          customers: [
            {
              ...customer,
              whatsapp_introduction_sent_at: confirmed ? markedAt : null,
            },
          ],
          rewardsInstalled: true,
          hasMore: false,
        },
      });
    if (body.op === "customer_purchases")
      return route.fulfill({
        json: {
          ok: true,
          purchases: {
            [customer.id]: {
              state: "confirmed",
              amountPaise: 10000,
              currency: "INR",
              orders: 1,
              phone: "+919876543210",
            },
          },
        },
      });
    if (body.op === "whatsapp_mark_sent") {
      attempts.push(body);
      if (attempts.length === 1)
        return route.fulfill({
          status: 503,
          json: {
            ok: false,
            message: "The sent mark could not be saved. Try again.",
          },
        });
      confirmed = true;
      return route.fulfill({
        json: { ok: true, kind: "introduction", markedAt },
      });
    }
    return route.fulfill({ json: { ok: true, requests: [] } });
  });
  async function unlock() {
    await page
      .getByLabel("Operator secret", { exact: true })
      .fill("fictional-outreach-operator");
    await page.getByRole("button", { name: "Open customer desk" }).click();
  }
  await page.goto("/operations/customers");
  await unlock();
  const intro = page.getByRole("button", {
    name: "WhatsApp introduction",
    exact: true,
  });
  await intro.click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Open WhatsApp", exact: true })
    .click();
  expect(attempts).toHaveLength(0);
  await expect(
    intro.locator('[data-outreach-sent="introduction"]'),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "I’ve sent it", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("could not be saved");
  await expect(
    intro.locator('[data-outreach-sent="introduction"]'),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "I’ve sent it", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    intro.locator('[data-outreach-sent="introduction"]'),
  ).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[1]).toMatchObject({
    account_id: customer.id,
    kind: "introduction",
    confirm: true,
  });
  await expect(intro).toHaveAttribute("title", /Marked sent/);
  await page.reload();
  await unlock();
  await expect(
    intro.locator('[data-outreach-sent="introduction"]'),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "WhatsApp signup", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send setup email", exact: true }),
  ).toBeVisible();
});

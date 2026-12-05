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
const script =
  "Hi Alice, this is Kalaivani calling from Aarla. You’ve previously ordered from us, including the Annapakshi Dabara Tumbler.\n\nWe recently sent you an email about GYVFT.\n\nHave you had a chance to register on GYVFT yet? I can help you get started.";
for (const width of [390, 1440]) {
  test(`Kalai can use both templates and record a retry-safe outcome at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const saves: Record<string, unknown>[] = [];
    let saved = false;
    await page.route("**/api/operations/auth", (route) =>
      route.fulfill({
        json: {
          ok: true,
          installed: true,
          actor: {
            id: "6cb6d4c5-2367-4778-b8a6-4d5abc24863e",
            kind: "user",
            username: "kalai",
            name: "Kalaivani",
            role: "operator",
          },
        },
      }),
    );
    await page.route("**/api/operations/requests", async (route) => {
      const d = route.request().postDataJSON();
      if (d.op === "record_customer_outreach") {
        saves.push(d);
        await new Promise((r) => setTimeout(r, 100));
        if (saves.length === 1)
          return route.fulfill({
            json: {
              ok: false,
              message: "Save could not be confirmed. Retry this outcome.",
            },
            status: 503,
          });
        saved = true;
        return route.fulfill({
          json: { ok: true, recordedAt: "2026-12-05T10:00:00Z" },
        });
      }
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
                      state: "confirmed",
                      amountPaise: 100000,
                      orders: 1,
                      currency: "INR",
                      phone: "+919876543210",
                    },
                  },
                }
              : d.op === "customer_outreach"
                ? {
                    ok: true,
                    outreach: {
                      template: d.template,
                      eligible: d.template === "initial_followup",
                      reason:
                        d.template === "order_feedback"
                          ? "No recent orders delivered 1–7 days ago."
                          : null,
                      basis: "6cb6d4c5-2367-4778-b8a6-4d5abc24863f",
                      dueAt: null,
                      emailSentAt: "2026-12-01T10:00:00Z",
                      products: [
                        { title: "Annapakshi Dabara Tumbler", quantity: 1 },
                      ],
                      purchaseWarning: null,
                      order: null,
                      script: d.template === "initial_followup" ? script : "",
                      history: saved
                        ? [
                            {
                              id: "6cb6d4c5-2367-4778-b8a6-4d5abc248632",
                              template: "initial_followup",
                              outcome: "no_answer",
                              operator: "Kalaivani",
                              recordedAt: "2026-12-05T10:00:00Z",
                              basis: "fixture",
                            },
                          ]
                        : [],
                    },
                  }
                : { ok: true, requests: [] },
      });
    });
    await page.goto("/operations/customers");
    await page
      .getByRole("button", { name: "Outreach for Alice", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Hi Alice, this is Kalaivani");
    await expect(
      dialog.getByRole("link", { name: "+919876543210" }),
    ).toHaveAttribute("href", "tel:+919876543210");
    expect(saves).toHaveLength(0);
    await dialog.getByRole("button", { name: /Order feedback/ }).click();
    await expect(dialog).toContainText(
      "No recent orders delivered 1–7 days ago.",
    );
    await expect(
      dialog.getByRole("button", { name: "Happy with order" }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: /Initial follow-up/ }).click();
    await expect(dialog).toContainText("Hi Alice");
    await page.screenshot({ path: `/tmp/gyvft-call-outreach-${width}.png` });
    const box = await dialog.boundingBox();
    expect(box!.width).toBeLessThan(width);
    expect(box!.height).toBeLessThan(950);
    await dialog
      .getByRole("button", { name: "No answer", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Save could not be confirmed",
    );
    await dialog
      .getByRole("button", { name: "Retry saving this outcome" })
      .click();
    await expect(dialog).toContainText("Saved: No answer");
    expect(saves).toHaveLength(2);
    expect(saves[0]).toEqual(saves[1]);
    await dialog.getByText("Recent outreach · 1").click();
    await expect(dialog).toContainText("Initial follow-up · Kalaivani");
    await dialog.getByRole("button", { name: "Close outreach" }).click();
    await page
      .getByRole("button", { name: "Outreach for Alice", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toContainText("Recent outreach · 1");
  });
}
test("an invitation younger than four days shows the due time and no outcome buttons", async ({
  page,
}) => {
  await page.route("**/api/operations/auth", (route) =>
    route.fulfill({
      json: {
        ok: true,
        installed: true,
        actor: {
          kind: "user",
          username: "kalai",
          name: "Kalaivani",
          role: "operator",
        },
      },
    }),
  );
  await page.route("**/api/operations/requests", (route) => {
    const d = route.request().postDataJSON();
    return route.fulfill({
      json:
        d.op === "customer_accounts"
          ? {
              ok: true,
              customers: [customer],
              hasMore: false,
              rewardsInstalled: true,
            }
          : d.op === "customer_outreach"
            ? {
                ok: true,
                outreach: {
                  eligible: false,
                  reason:
                    "Initial follow-up is available four days after the first invitation email was sent.",
                  dueAt: "2026-12-06T10:00:00Z",
                  history: [],
                },
              }
            : { ok: true, purchases: {}, requests: [] },
    });
  });
  await page.goto("/operations/customers");
  await page
    .getByRole("button", { name: "Outreach for Alice", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Available 6 Dec");
  await expect(dialog.getByRole("button", { name: "No answer" })).toHaveCount(
    0,
  );
});

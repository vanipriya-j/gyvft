import { test, expect } from "@playwright/test";
for (const width of [360, 390, 1150, 1440])
  test(`public customer help works without sign-in at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/help");
    await expect(
      page.getByRole("heading", { level: 1, name: "Help with your GYVFT." }),
    ).toBeVisible();
    const consent = page.getByRole("button", {
      name: "Reject optional",
      exact: true,
    });
    await consent.click();
    await expect(
      page.getByRole("navigation", { name: "Help topics" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/gyvft-help-${width}.png` });
    const search = page.getByRole("searchbox", {
      name: "Search the help guide",
    });
    await search.fill("password");
    await expect(
      page.getByRole("status").filter({ hasText: "answers found" }),
    ).toBeVisible();
    const reset = page.locator("details#password");
    await expect(reset).toHaveAttribute("open", "");
    await expect(reset).toContainText("newest email link");
    await expect(
      page.getByRole("link", { name: "Reset my password", exact: true }),
    ).toHaveAttribute("href", "/account/login?mode=forgot");
    await search.fill("no-matching-help-topic-xyz");
    await expect(
      page.getByRole("heading", { name: "No matching answers yet." }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show the full guide" }).click();
    await page.getByRole("button", { name: "Expand answers" }).click();
    await expect(page.locator("details#earn-points")).toHaveAttribute(
      "open",
      "",
    );
    await expect(page.locator("details#earn-points")).toContainText(
      "excluding GST",
    );
    await expect(page.locator("details#zero-points")).toContainText(
      "orders awaiting review",
    );
    await page.getByRole("button", { name: "Collapse answers" }).click();
    await expect(page.locator("details#earn-points")).not.toHaveAttribute(
      "open",
      "",
    );
    await page
      .getByRole("navigation", { name: "Help topics" })
      .getByRole("link", { name: "Aarla reward points", exact: true })
      .click();
    await expect(page).toHaveURL(/#rewards$/);
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  });
test("help is linked from the public header, footer and account sign-in", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/");
  await expect(
    page
      .locator("header")
      .getByRole("link", { name: "Help", exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page
      .locator("footer")
      .getByRole("link", { name: "Help guide", exact: true }),
  ).toHaveAttribute("href", "/help");
  await page.goto("/account/login");
  await expect(
    page
      .getByRole("navigation", { name: "Customer navigation" })
      .getByRole("link", { name: "Help", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
test("the public guide never requires Operations credentials", async ({
  request,
}) => {
  const response = await request.get("/help");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("Help with your GYVFT.");
  expect(html).not.toContain("SETUP_SECRET");
  expect(html).not.toContain("Operator secret");
});

import { it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  rolloutOrderDecision,
  rolloutDelivery,
} from "@/lib/rewards/client-order-policy";
import {
  rolloutContact,
  isBusinessHold,
} from "@/lib/rewards/client-rollout-model";
import { rewardAvailableAt } from "@/lib/rewards/hold-clock";
import { migrationFiles } from "@/lib/database/migrations";
import {
  clientRolloutFile,
  clientRolloutChecksum,
} from "@/lib/database/client-rollout-activation";
import { operationsPolicy } from "@/lib/operations/policy";
import { order, native, bag, ago } from "../fixtures/client-rollout";
const policy = { businessHoldPaise: 2500000 };
it("allocates manual retail totals rather than zero line totals without per-order review", () => {
  const d = rolloutOrderDecision(order(), policy);
  expect(d.classified).toMatchObject({
    classification: "d2c",
    eligiblePaise: 110000,
  });
  expect(d.delivery.at).toBeNull();
});
it("never treats fulfillment timestamps, store pickup or a partially delivered shipment as delivery proof", () => {
  const o = order();
  expect(rolloutDelivery(o).at).toBeNull();
  o.fulfillments[0].requiresShipping = false;
  expect(rolloutDelivery(o).at).toBeNull();
  o.fulfillments[0].deliveredAt = ago(15);
  expect(rolloutDelivery(o).at).toBe(o.fulfillments[0].deliveredAt);
  o.fulfillments.push({ ...o.fulfillments[0], deliveredAt: null });
  expect(rolloutDelivery(o).at).toBeNull();
});
it("keeps pending delivery dates separate from the legacy payment clock", () => {
  const paid = ago(90);
  expect(
    rewardAvailableAt({
      hold_basis: "delivery",
      delivered_at: null,
      paid_at: paid,
    }),
  ).toBeNull();
  expect(
    rewardAvailableAt({ hold_basis: "payment", paid_at: paid })!.getTime(),
  ).toBe(Date.parse(paid) + 14 * 86400000);
});
it("excludes unpaid no-email orders and redemption/test/business orders", () => {
  for (const change of [
    {
      displayFinancialStatus: "PENDING",
      customer: { id: native().id, defaultEmailAddress: null },
    },
    { test: true },
    { tags: ["b2b"] },
    {
      discountApplications: {
        pageInfo: { hasNextPage: false },
        nodes: [{ __typename: "DiscountCodeApplication", code: "GYVFTR-demo" }],
      },
    },
  ])
    expect(
      rolloutOrderDecision({ ...order(), ...change }, policy).classified
        .classification,
    ).toBe("excluded");
});
it("uses retained discounted merchandise without GST or shipping tax", () => {
  const o = order();
  o.displayFinancialStatus = "PARTIALLY_REFUNDED";
  o.currentSubtotalPriceSet = bag("1180.00");
  o.currentTotalTaxSet = bag("198.00");
  o.shippingLines.nodes = [{ taxLines: [{ priceSet: bag("18.00") }] }];
  expect(rolloutOrderDecision(o, policy).classified.eligiblePaise).toBe(100000);
  o.lineItems.pageInfo.hasNextPage = true;
  expect(rolloutOrderDecision(o, policy).classified.classification).toBe(
    "review",
  );
});
it("flags contact gaps using own-name address fallback and holds large/business history", () => {
  const c = native();
  c.defaultAddress = {
    firstName: "Fixture",
    lastName: "Customer",
    phone: "09876543210",
    countryCodeV2: "IN",
    company: null,
  };
  expect(rolloutContact(c, policy).phone).toBe("919876543210");
  c.defaultEmailAddress = null;
  c.defaultAddress.firstName = "Another";
  expect(rolloutContact(c, policy).flags).toEqual([
    "missing_email",
    "missing_phone",
  ]);
  c.amountSpent.amount = "25000.00";
  expect(isBusinessHold(rolloutContact(c, policy).flags)).toBe(true);
});
it("pins additive rollout storage and keeps it out of generic activation", async () => {
  expect(await migrationFiles("customer-rollout")).toEqual([clientRolloutFile]);
  expect(await migrationFiles("customer")).not.toContain(clientRolloutFile);
  const sql = readFileSync("supabase/migrations/" + clientRolloutFile, "utf8");
  expect(createHash("sha256").update(sql).digest("hex")).toBe(
    clientRolloutChecksum,
  );
  expect(sql).not.toMatch(
    /\b(?:DELETE\s+FROM|TRUNCATE|DROP\s+(?:TABLE|SCHEMA))\b/i,
  );
});
it("allows staff reports but reserves batch writes for the owner", () => {
  for (const op of ["rollout_status", "rollout_report"])
    expect(operationsPolicy("rewards", op)).toEqual({
      owner: false,
      write: false,
    });
  for (const op of ["rollout_begin", "rollout_scan", "rollout_process"])
    expect(operationsPolicy("rewards", op)).toEqual({
      owner: true,
      write: true,
    });
});

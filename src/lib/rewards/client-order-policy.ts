import { rewardOrderFact } from "@/services/shopify/rewards";
import { paise, classifyOrder, type OrderFact } from "./policy";
import type { RolloutOrder } from "./client-rollout-source";
import type { RolloutPolicy } from "./client-rollout-model";
export function rolloutDelivery(raw: RolloutOrder) {
  if (
    raw.test ||
    raw.cancelledAt ||
    raw.displayFulfillmentStatus !== "FULFILLED" ||
    !raw.fulfillments.length ||
    raw.fulfillments.length >= 50
  )
    return { at: null, source: null };
  const active = raw.fulfillments.filter(
    (f) => !["CANCELLED", "FAILURE", "ERROR"].includes(f.status),
  );
  if (!active.length || active.some((f) => f.status !== "SUCCESS"))
    return { at: null, source: null };
  const actual = active.every(
    (f) => f.deliveredAt && Number.isFinite(Date.parse(f.deliveredAt)),
  );
  if (actual)
    return {
      at: new Date(
        Math.max(...active.map((f) => Date.parse(f.deliveredAt!))),
      ).toISOString(),
      source: "confirmed_delivery",
    };
  return { at: null, source: null };
}
export function rolloutOrderDecision(raw: RolloutOrder, policy: RolloutPolicy) {
  const fact = rewardOrderFact(raw),
    standard = classifyOrder(fact);
  if (standard.classification === "excluded")
    return { fact, classified: standard, delivery: rolloutDelivery(raw) };
  if (!fact.paid)
    return {
      fact,
      classified: {
        classification: "excluded" as const,
        reason: "Not fully paid",
        eligiblePaise: 0,
      },
      delivery: rolloutDelivery(raw),
    };
  const review = (reason: string) => ({
    fact,
    classified: { classification: "review" as const, reason, eligiblePaise: 0 },
    delivery: rolloutDelivery(raw),
  });
  if (!fact.customer || fact.currency !== "INR")
    return review("Customer identity or currency needs review");
  if (
    raw.lineItems.pageInfo.hasNextPage ||
    raw.discountApplications.pageInfo.hasNextPage ||
    raw.shippingLines.pageInfo.hasNextPage
  )
    return review(
      "Incomplete merchandise or discount evidence – held separately",
    );
  let amount = fact.eligiblePaise;
  const money = [
    raw.currentSubtotalPriceSet,
    raw.currentTotalTaxSet,
    ...raw.shippingLines.nodes.flatMap((l) =>
      l.taxLines.map((t) => t.priceSet),
    ),
  ];
  if (money.some((m) => m.shopMoney.currencyCode !== "INR"))
    return review("Merchandise currency needs review");
  if (!raw.lineItems.nodes.some((l) => l.isGiftCard)) {
    const shippingTax = raw.shippingLines.nodes.reduce(
      (sum, l) =>
        sum +
        l.taxLines.reduce((n, t) => n + paise(t.priceSet.shopMoney.amount), 0),
      0,
    );
    const merchandiseTax =
      paise(raw.currentTotalTaxSet.shopMoney.amount) - shippingTax;
    amount =
      paise(raw.currentSubtotalPriceSet.shopMoney.amount) -
      (raw.taxesIncluded ? merchandiseTax : 0);
    if (merchandiseTax < 0 || amount < 0)
      return review("Merchandise totals need review");
  } else if (!fact.complete)
    return review("Edited gift-card merchandise needs review");
  if (amount >= policy.businessHoldPaise)
    return review("Large merchandise value – business review hold");
  const candidate: OrderFact = { ...fact, eligiblePaise: amount };
  return {
    fact: candidate,
    classified: {
      classification: "d2c" as const,
      reason:
        "Paid retail merchandise – bulk allocation; business holds applied",
      eligiblePaise: amount,
    },
    delivery: rolloutDelivery(raw),
  };
}

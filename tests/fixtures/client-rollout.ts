import type { RolloutOrder } from "@/lib/rewards/client-rollout-source";
import type { RolloutNativeCustomer } from "@/lib/rewards/client-rollout-model";
export const bag = (amount: string) => ({
  shopMoney: { amount, currencyCode: "INR" },
});
export const ago = (days: number) =>
  new Date(Date.now() - days * 86400000).toISOString();
export function native(
  id = "gid://shopify/Customer/42",
): RolloutNativeCustomer {
  return {
    id,
    displayName: "Fixture Customer",
    numberOfOrders: "1",
    tags: [],
    defaultEmailAddress: {
      emailAddress: "fixture@example.test",
      validFormat: true,
      marketingState: "NOT_SUBSCRIBED",
    },
    defaultPhoneNumber: null,
    defaultAddress: null,
    amountSpent: { amount: "1100.00", currencyCode: "INR" },
  };
}
export function order(id = "gid://shopify/Order/42"): RolloutOrder {
  return {
    id,
    name: "#FIXTURE",
    createdAt: ago(90),
    updatedAt: ago(89),
    test: false,
    cancelledAt: null,
    sourceName: "shopify_draft_order",
    tags: [],
    taxesIncluded: true,
    displayFinancialStatus: "PAID",
    purchasingEntity: { __typename: "Customer" },
    customer: {
      id: "gid://shopify/Customer/42",
      defaultEmailAddress: { emailAddress: "fixture@example.test" },
    },
    transactions: [{ kind: "SALE", status: "SUCCESS", processedAt: ago(89) }],
    totalOutstandingSet: bag("0.00"),
    lineItems: {
      pageInfo: { hasNextPage: false },
      nodes: [
        {
          id: "L1",
          isGiftCard: false,
          quantity: 1,
          currentQuantity: 1,
          product: null,
          variant: null,
          originalTotalSet: bag("0.00"),
          discountAllocations: [],
          taxLines: [],
        },
      ],
    },
    discountApplications: { pageInfo: { hasNextPage: false }, nodes: [] },
    currentSubtotalPriceSet: bag("1100.00"),
    currentTotalTaxSet: bag("0.00"),
    shippingLines: { pageInfo: { hasNextPage: false }, nodes: [] },
    displayFulfillmentStatus: "FULFILLED",
    fulfillments: [
      {
        status: "SUCCESS",
        deliveredAt: null,
        createdAt: ago(85),
        requiresShipping: true,
      },
    ],
  };
}

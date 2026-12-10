import "server-only";
import { createHash } from "node:crypto";
import { ShopifyError } from "@/services/shopify/admin-auth";
import {
  rewardsShopify,
  REWARD_ORDER_FIELDS,
  ensureRewardConnection,
  type RawRewardOrder,
} from "@/services/shopify/rewards";
import {
  rolloutContact,
  RolloutBudgetPause,
  type RolloutPolicy,
  type RolloutNativeCustomer,
} from "./client-rollout-model";
import { rewardConflict } from "./store";
export const isRolloutThrottled = (e: unknown) =>
  e instanceof ShopifyError && e.details?.providerCode === "THROTTLED";
// These operations are reads; retrying here never replays a financial mutation.
async function read<T>(
  query: string,
  variables: Record<string, unknown>,
  deadline = Date.now() + 25000,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() >= deadline) throw new RolloutBudgetPause();
    try {
      return await rewardsShopify<T>(query, variables);
    } catch (e) {
      const delay = 1000 * 2 ** attempt;
      if (
        !isRolloutThrottled(e) ||
        attempt >= 3 ||
        Date.now() + delay + 10000 > deadline
      )
        throw e;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
export const ROLLOUT_CONTACT_FIELDS = `fragment GYVFTClientContact on Customer { id displayName numberOfOrders tags defaultEmailAddress { emailAddress validFormat marketingState } defaultPhoneNumber { phoneNumber } defaultAddress { firstName lastName phone countryCodeV2 company } amountSpent { amount currencyCode } }`;
export const ROLLOUT_CONTACTS =
  `query GYVFTClientContacts($after:String) { customers(first:100,after:$after,sortKey:ID) { pageInfo { hasNextPage endCursor } nodes { ...GYVFTClientContact } } }` +
  ROLLOUT_CONTACT_FIELDS;
export const ROLLOUT_CUSTOMER =
  `query GYVFTClientContact($id:ID!) { customer(id:$id) { ...GYVFTClientContact } }` +
  ROLLOUT_CONTACT_FIELDS;
export const ROLLOUT_INVITATION_CONTACTS =
  `query GYVFTClientInvitationContacts($ids:[ID!]!){nodes(ids:$ids){__typename ... on Customer {...GYVFTClientContact}}}` +
  ROLLOUT_CONTACT_FIELDS;
export async function fetchRolloutInvitationContacts(ids: string[]) {
  if (ids.length > 25 || new Set(ids).size !== ids.length)
    throw rewardConflict("Invalid invitation contact batch.");
  const r = await read<{ nodes: (RolloutNativeCustomer | null)[] }>(
    ROLLOUT_INVITATION_CONTACTS,
    { ids },
  );
  const contacts = r.nodes.filter(
    (c): c is RolloutNativeCustomer => !!c && ids.includes(c.id),
  );
  if (new Set(contacts.map((c) => c.id)).size !== contacts.length)
    throw rewardConflict(
      "Contact identities repeated; invitations remain queued.",
    );
  return new Map(contacts.map((c) => [c.id, c]));
}
export const ROLLOUT_ORDER_FIELDS = `fragment GYVFTClientOrder on Order {
 ...GYVFTRewardOrder name displayFulfillmentStatus
 currentSubtotalPriceSet { shopMoney { amount currencyCode } } currentTotalTaxSet { shopMoney { amount currencyCode } }
 shippingLines(first:10) { pageInfo { hasNextPage } nodes { taxLines { priceSet { shopMoney { amount currencyCode } } } } }
 fulfillments(first:50) { status deliveredAt createdAt requiresShipping }
}`;
export const ROLLOUT_ORDERS =
  `query GYVFTClientOrders($query:String!,$after:String) { orders(first:5,after:$after,query:$query,sortKey:UPDATED_AT) { pageInfo { hasNextPage endCursor } nodes { ...GYVFTClientOrder } } }` +
  ROLLOUT_ORDER_FIELDS +
  REWARD_ORDER_FIELDS;
export const ROLLOUT_ORDER_NODES =
  `query GYVFTClientOrderNodes($ids:[ID!]!) { nodes(ids:$ids) { __typename ... on Order { ...GYVFTClientOrder } } }` +
  ROLLOUT_ORDER_FIELDS +
  REWARD_ORDER_FIELDS;
type Money = { shopMoney: { amount: string; currencyCode: string } };
export type RolloutOrder = RawRewardOrder & {
  name: string;
  displayFulfillmentStatus: string;
  currentSubtotalPriceSet: Money;
  currentTotalTaxSet: Money;
  shippingLines: {
    pageInfo: { hasNextPage: boolean };
    nodes: { taxLines: { priceSet: Money }[] }[];
  };
  fulfillments: {
    status: string;
    deliveredAt: string | null;
    createdAt: string;
    requiresShipping: boolean;
  }[];
};
// Owner-identified business IDs are added as one-way fingerprints, never contact data.
const heldCustomers = new Set<string>([
  "b9fc8e0b95162c8cf18e81bcf4396bc602f2b2908f28fe8c81266e542f4f80ca",
  "01d2549d8ee07193bd5ad8334e4384ee0940c7bb847dbd4198fabf5347cedcf4",
  "081f515bada4ad1f3cd7ee346f70b8f90f3a0b98388a64b91ed81c506c152ac4",
  "e23e6a0b43d9e994d978ff5c3f16c22e45eb98aec264c47b834b3f28f6c82c3a",
]);
export const nativeHoldDigest = (id: string) =>
  createHash("sha256")
    .update("gyvft-client-rollout-business:" + id)
    .digest("hex");
export const isKnownBusiness = (id: string) =>
  heldCustomers.has(nativeHoldDigest(id));
export function classifyRolloutContact(
  c: RolloutNativeCustomer,
  policy: RolloutPolicy,
) {
  const contact = rolloutContact(c, policy);
  if (heldCustomers.has(nativeHoldDigest(c.id)))
    contact.flags.push("known_business");
  return contact;
}
export async function readRolloutContactPage(after: string | null) {
  const r = await read<{
    customers: {
      nodes: RolloutNativeCustomer[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
  }>(ROLLOUT_CONTACTS, { after });
  if (
    r.customers.pageInfo.hasNextPage &&
    (!r.customers.pageInfo.endCursor ||
      r.customers.pageInfo.endCursor === after)
  )
    throw rewardConflict(
      "The customer scan could not advance. Retry this page.",
    );
  return r.customers;
}
export async function fetchRolloutCustomer(id: string, deadline?: number) {
  const r = await read<{ customer: RolloutNativeCustomer | null }>(
    ROLLOUT_CUSTOMER,
    { id },
    deadline,
  );
  if (r.customer?.id !== id)
    throw rewardConflict("This Aarla customer could not be confirmed.");
  return r.customer;
}
export async function fetchRolloutOrders(
  id: string,
  deadline = Date.now() + 15000,
) {
  await ensureRewardConnection();
  const orders: RolloutOrder[] = [];
  let after: string | null = null;
  for (let page = 0; page < 40 && Date.now() < deadline; page++) {
    const r: {
      orders: {
        nodes: RolloutOrder[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await read(
      ROLLOUT_ORDERS,
      {
        query: `customer_id:${id.split("/").at(-1)}`,
        after,
      },
      deadline,
    );
    for (const o of r.orders.nodes) {
      if (o.customer?.id !== id || orders.some((x) => x.id === o.id))
        throw rewardConflict(
          "Customer order ownership or pagination changed. Retry before importing.",
        );
      orders.push(o);
    }
    if (!r.orders.pageInfo.hasNextPage) return orders;
    if (!r.orders.pageInfo.endCursor || r.orders.pageInfo.endCursor === after)
      break;
    after = r.orders.pageInfo.endCursor;
  }
  if (Date.now() >= deadline) throw new RolloutBudgetPause();
  throw rewardConflict(
    "Order history was incomplete. The customer is held for retry, not assigned zero points.",
  );
}

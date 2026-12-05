import "server-only";
import { shopifyRequest, CUSTOMER_LOOKUP } from "./shopify";
import { AppError } from "@/lib/errors/app-error";
import {
  DAY,
  feedbackWindow,
  type CallTemplate,
  type CallProduct,
} from "./call-outreach-model";

export const CALL_ORDERS = `query GYVFTOutreachOrders($id:ID!,$first:Int!,$query:String,$after:String,$sort:OrderSortKeys!) {
 customer(id:$id) { id defaultEmailAddress { emailAddress }
  orders(first:$first,after:$after,query:$query,sortKey:$sort,reverse:true) {
   pageInfo { hasNextPage endCursor }
   nodes { id name createdAt test cancelledAt displayFulfillmentStatus
    lineItems(first:30) { pageInfo { hasNextPage } nodes { title quantity currentQuantity } }
    fulfillments(first:50) { status deliveredAt }
   }
  }
 }
}`;
export type CallOrder = {
  id: string;
  name: string;
  createdAt: string;
  test: boolean;
  cancelledAt: string | null;
  displayFulfillmentStatus: string;
  lineItems: {
    pageInfo: { hasNextPage: boolean };
    nodes: { title: string; quantity: number; currentQuantity: number }[];
  };
  fulfillments: { status: string; deliveredAt: string | null }[];
};
type Result = {
  customer: null | {
    id: string;
    defaultEmailAddress: { emailAddress: string } | null;
    orders: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: CallOrder[];
    };
  };
};
export function deliveredOrder(order: CallOrder) {
  if (
    order.test ||
    order.cancelledAt ||
    order.displayFulfillmentStatus !== "FULFILLED"
  )
    return null;
  if (order.fulfillments.length >= 50)
    throw new Error("Incomplete fulfillment history");
  const active = order.fulfillments.filter(
    (f) =>
      f.status !== "CANCELLED" &&
      f.status !== "FAILURE" &&
      f.status !== "ERROR",
  );
  if (
    !active.length ||
    active.some(
      (f) =>
        f.status !== "SUCCESS" ||
        !f.deliveredAt ||
        !Number.isFinite(Date.parse(f.deliveredAt)),
    )
  )
    return null;
  return new Date(
    Math.max(...active.map((f) => Date.parse(f.deliveredAt!))),
  ).toISOString();
}
export function orderProducts(orders: CallOrder[]): CallProduct[] {
  const products = new Map<string, number>();
  for (const o of orders)
    for (const p of o.lineItems.nodes) {
      if (p.currentQuantity > 0 && p.title.trim())
        products.set(p.title, (products.get(p.title) || 0) + p.currentQuantity);
    }
  return [...products].map(([title, quantity]) => ({ title, quantity }));
}
export async function callOrderDetails(
  email: string,
  ids: string[],
  template: CallTemplate,
  now: number,
) {
  try {
    if (
      ids.length > 1 ||
      ids.some((id) => !/^gid:\/\/shopify\/Customer\/\d+$/.test(id))
    )
      throw Error("Ambiguous links");
    let id = ids[0];
    if (!id) {
      const result = await shopifyRequest<{
        customers: {
          nodes: {
            id: string;
            defaultEmailAddress: { emailAddress: string } | null;
          }[];
        };
      }>(CUSTOMER_LOOKUP, { query: `email:${JSON.stringify(email)}` });
      if (result.customers.nodes.length >= 20)
        throw Error("Incomplete customer search");
      const matches = result.customers.nodes.filter(
        (c) => c.defaultEmailAddress?.emailAddress.toLowerCase() === email,
      );
      if (matches.length > 1) throw Error("Ambiguous customers");
      if (!matches.length)
        return { products: [], order: null, truncated: false };
      id = matches[0].id;
    }
    let after: string | null = null;
    const orders: CallOrder[] = [];
    let complete = false;
    for (let page = 0; page < (template === "order_feedback" ? 5 : 1); page++) {
      const result: Result = await shopifyRequest(CALL_ORDERS, {
        id,
        first: template === "order_feedback" ? 10 : 5,
        after,
        query:
          template === "order_feedback"
            ? `updated_at:>='${new Date(now - 7 * DAY).toISOString()}'`
            : null,
        sort: template === "order_feedback" ? "UPDATED_AT" : "CREATED_AT",
      });
      if (
        !result.customer ||
        result.customer.id !== id ||
        result.customer.defaultEmailAddress?.emailAddress.toLowerCase() !==
          email
      )
        throw Error("Customer identity changed");
      orders.push(
        ...result.customer.orders.nodes.filter(
          (o) => !o.test && !o.cancelledAt,
        ),
      );
      const pagination = result.customer.orders.pageInfo;
      if (!pagination.hasNextPage) {
        complete = true;
        break;
      }
      if (!pagination.endCursor || pagination.endCursor === after)
        throw Error("Incomplete history");
      after = pagination.endCursor;
    }
    if (template === "order_feedback" && !complete)
      throw Error("Incomplete delivery history");
    if (template === "initial_followup")
      return {
        products: orderProducts(orders),
        order: null,
        truncated: orders.some((o) => o.lineItems.pageInfo.hasNextPage),
      };
    const recent = orders
      .map((o) => ({ order: o, deliveredAt: deliveredOrder(o) }))
      .filter(
        (o): o is { order: CallOrder; deliveredAt: string } =>
          !!o.deliveredAt && feedbackWindow(o.deliveredAt, now),
      )
      .sort(
        (a, b) =>
          b.deliveredAt.localeCompare(a.deliveredAt) ||
          b.order.id.localeCompare(a.order.id),
      )[0];
    return {
      products: recent ? orderProducts([recent.order]) : [],
      order: recent
        ? {
            id: recent.order.id,
            name: recent.order.name,
            deliveredAt: recent.deliveredAt,
          }
        : null,
      truncated: !!recent?.order.lineItems.pageInfo.hasNextPage,
    };
  } catch {
    throw new AppError(
      "INTEGRATION_ERROR",
      "Aarla order details could not be confirmed. Please retry.",
    );
  }
}

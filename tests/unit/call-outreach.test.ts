import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/customer/shopify", () => ({
  shopifyRequest: request,
  CUSTOMER_LOOKUP: "lookup",
}));
import {
  callOrderDetails,
  deliveredOrder,
  type CallOrder,
} from "@/lib/customer/call-outreach-orders";
import {
  DAY,
  followupDue,
  feedbackWindow,
  callScript,
} from "@/lib/customer/call-outreach-model";
const now = Date.parse("2026-12-05T10:00:00Z"),
  email = "fixture@example.test",
  customerId = "gid://shopify/Customer/1";
function order(id = "1", days = 2): CallOrder {
  return {
    id: "gid://shopify/Order/" + id,
    name: "#" + id,
    createdAt: "2026-10-01T00:00:00Z",
    test: false,
    cancelledAt: null,
    displayFulfillmentStatus: "FULFILLED",
    lineItems: {
      pageInfo: { hasNextPage: false },
      nodes: [{ title: "Memorable tumbler", quantity: 1, currentQuantity: 1 }],
    },
    fulfillments: [
      {
        status: "SUCCESS",
        deliveredAt: new Date(now - days * DAY).toISOString(),
      },
    ],
  };
}
function result(orders: CallOrder[], more = false, cursor = "next") {
  return {
    customer: {
      id: customerId,
      defaultEmailAddress: { emailAddress: email },
      orders: {
        nodes: orders,
        pageInfo: { hasNextPage: more, endCursor: more ? cursor : null },
      },
    },
  };
}
beforeEach(() => {
  request.mockReset();
});
it("makes follow-up due exactly four days after sending, including a Wednesday to Sunday", () => {
  const sent = "2026-12-02T10:00:00Z",
    due = Date.parse(sent) + 4 * DAY;
  expect(followupDue(null, now)).toBeNull();
  expect(followupDue(sent, due - 1)?.eligible).toBe(false);
  expect(followupDue(sent, due)).toEqual({
    eligible: true,
    dueAt: "2026-12-06T10:00:00.000Z",
  });
});
it("limits feedback to one through seven full days since delivery", () => {
  for (const days of [1, 2, 7])
    expect(feedbackWindow(new Date(now - days * DAY).toISOString(), now)).toBe(
      true,
    );
  for (const days of [-1, 0, 0.99, 7.01, 8])
    expect(feedbackWindow(new Date(now - days * DAY).toISOString(), now)).toBe(
      false,
    );
  expect(feedbackWindow("invalid", now)).toBe(false);
});
it("requires full delivery of every active split shipment; fulfillment alone is not delivery", () => {
  const o = order();
  expect(deliveredOrder(o)).toBe(o.fulfillments[0].deliveredAt);
  o.fulfillments.push({ status: "SUCCESS", deliveredAt: null });
  expect(deliveredOrder(o)).toBeNull();
  o.fulfillments[1].deliveredAt = new Date(now - DAY).toISOString();
  expect(deliveredOrder(o)).toBe(o.fulfillments[1].deliveredAt);
  o.fulfillments.push({ status: "CANCELLED", deliveredAt: null });
  expect(deliveredOrder(o)).toBe(o.fulfillments[1].deliveredAt);
  o.displayFulfillmentStatus = "PARTIALLY_FULFILLED";
  expect(deliveredOrder(o)).toBeNull();
});
it("finds the latest delivery across pages, even for an order placed months ago", async () => {
  request
    .mockResolvedValueOnce(result([order("1", 6)], true))
    .mockResolvedValueOnce(result([order("2", 2), order("3", 9)]));
  const r = await callOrderDetails(email, [customerId], "order_feedback", now);
  expect(r.order?.id).toBe("gid://shopify/Order/2");
  expect(request.mock.calls[0][1]).toMatchObject({
    id: customerId,
    first: 10,
    sort: "UPDATED_AT",
  });
  expect(request.mock.calls[0][1].query).toContain("updated_at");
  expect(request.mock.calls[1][1].after).toBe("next");
});
it("does not treat unfulfilled, cancelled, test or older deliveries as a recent order", async () => {
  const unfulfilled = order("1");
  unfulfilled.fulfillments[0].deliveredAt = null;
  const cancelled = order("2");
  cancelled.cancelledAt = new Date(now).toISOString();
  const test = order("3");
  test.test = true;
  request.mockResolvedValue(
    result([unfulfilled, cancelled, test, order("4", 8), order("5", 0.5)]),
  );
  expect(
    (await callOrderDetails(email, [customerId], "order_feedback", now)).order,
  ).toBeNull();
});
it("fails closed for incomplete history, customer mismatch, ambiguous identities or provider failure", async () => {
  request.mockResolvedValue(result([order()], true));
  await expect(
    callOrderDetails(email, [customerId], "order_feedback", now),
  ).rejects.toThrow(/could not be confirmed/);
  request.mockResolvedValue({
    customer: {
      ...result([]).customer,
      defaultEmailAddress: { emailAddress: "someoneelse@example.test" },
    },
  });
  await expect(
    callOrderDetails(email, [customerId], "order_feedback", now),
  ).rejects.toThrow();
  await expect(
    callOrderDetails(
      email,
      [customerId, "gid://shopify/Customer/2"],
      "order_feedback",
      now,
    ),
  ).rejects.toThrow();
  request.mockRejectedValue(Error("Provider down"));
  await expect(
    callOrderDetails(email, [customerId], "order_feedback", now),
  ).rejects.toThrow();
});
it("exact-email fallback never creates or chooses an ambiguous customer", async () => {
  request
    .mockResolvedValueOnce({
      customers: {
        nodes: [
          { id: customerId, defaultEmailAddress: { emailAddress: email } },
        ],
      },
    })
    .mockResolvedValueOnce(result([order()]));
  expect(
    (await callOrderDetails(email, [], "order_feedback", now)).order,
  ).toBeTruthy();
  request.mockResolvedValueOnce({ customers: { nodes: [] } });
  expect(
    (await callOrderDetails(email, [], "order_feedback", now)).order,
  ).toBeNull();
  expect(
    request.mock.calls.every((c) => !String(c[0]).includes("mutation")),
  ).toBe(true);
});
it("uses products and recorded communication status without assuming WhatsApp sending or signup", () => {
  const input = {
    template: "initial_followup" as const,
    name: "Customer Surname",
    caller: "Kalaivani",
    whatsapp: false,
    registered: false,
    products: [
      { title: "Coin purse", quantity: 2 },
      { title: "Annapakshi Dabara Tumbler", quantity: 1 },
    ],
  };
  const script = callScript(input);
  expect(script).toContain("Hi Customer, this is Kalaivani");
  expect(script).toContain("including Annapakshi Dabara Tumbler");
  expect(script).toContain("sent you an email");
  expect(script).not.toContain("WhatsApp");
  expect(callScript({ ...input, whatsapp: true, registered: true })).toContain(
    "a WhatsApp message and an email",
  );
  expect(callScript({ ...input, registered: true })).not.toContain(
    "we’d love for you to register",
  );
});
it("always gives complete scripts, and never invents email sending or a matched order", () => {
  const input = {
    template: "initial_followup" as const,
    name: "Alice",
    caller: "Kalaivani",
    whatsapp: false,
    email: false,
    registered: false,
    products: [],
  };
  const initial = callScript(input);
  expect(initial).toContain("We’re introducing GYVFT");
  expect(initial).toContain("family occasions, return gifts");
  expect(initial).not.toContain("sent you");
  expect(callScript({ ...input, whatsapp: true })).toContain(
    "a WhatsApp message",
  );
  expect(callScript({ ...input, whatsapp: true })).not.toContain(
    "and an email",
  );
  const preview = callScript({ ...input, template: "order_feedback" });
  expect(preview).toContain("[order number]");
  expect(preview).toContain("[items ordered]");
  expect(preview).toContain("Was everything as you expected");
  expect(
    callScript({
      ...input,
      template: "order_feedback",
      order: { name: "#123" },
    }),
  ).not.toContain("[items ordered]");
});

import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ shop: vi.fn() }));
vi.mock("@/lib/customer/shopify", () => ({ shopifyRequest: state.shop }));
import {
  readPreparedPilotPage,
  pilotSelectionDigest,
  preparedPilotSelection,
} from "@/lib/rewards/prepared-pilot";
const id = "gid://shopify/Customer/42",
  outside = "gid://shopify/Customer/99";
const selection = [pilotSelectionDigest(id)];
const detail = {
  __typename: "Customer",
  id,
  displayName: "Fictional selected customer",
  defaultEmailAddress: {
    emailAddress: "selected@example.test",
    validFormat: true,
    marketingState: "SUBSCRIBED",
  },
  numberOfOrders: "2",
};
describe("private prepared customer batch", () => {
  beforeEach(() => state.shop.mockReset());
  it("contains exactly 50 distinct selection digests without raw contacts or IDs", () => {
    expect(preparedPilotSelection).toHaveLength(50);
    expect(new Set(preparedPilotSelection).size).toBe(50);
    expect(
      preparedPilotSelection.every((value) => /^[a-f0-9]{64}$/.test(value)),
    ).toBe(true);
  });
  it("reads only IDs for unselected customers and returns details only for the selected batch", async () => {
    state.shop
      .mockResolvedValueOnce({
        customers: {
          nodes: [{ id: outside }, { id }],
          pageInfo: { hasNextPage: true, endCursor: "page-2" },
        },
      })
      .mockResolvedValueOnce({ nodes: [detail] });
    const result = await readPreparedPilotPage(null, selection);
    expect(result).toMatchObject({
      total: 1,
      more: true,
      after: "page-2",
      matches: [
        {
          rank: 1,
          customer: {
            shopifyCustomerId: id,
            email: "selected@example.test",
            name: detail.displayName,
          },
        },
      ],
    });
    expect(state.shop.mock.calls[0][0]).not.toContain("email");
    expect(state.shop.mock.calls[1][1]).toEqual({ ids: [id] });
    expect(state.shop.mock.calls.every(([q]) => q.startsWith("query "))).toBe(
      true,
    );
  });
  it("does not fetch or expose names and emails when the page has no selected IDs", async () => {
    state.shop.mockResolvedValue({
      customers: {
        nodes: [{ id: outside }],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    });
    expect((await readPreparedPilotPage(null, selection)).matches).toEqual([]);
    expect(state.shop).toHaveBeenCalledTimes(1);
  });
  it("rejects foreign, missing and repeated returned customer identities", async () => {
    for (const nodes of [
      [{ ...detail, id: outside }],
      [null],
      [],
      [detail, detail],
    ]) {
      state.shop
        .mockReset()
        .mockResolvedValueOnce({
          customers: {
            nodes: [{ id }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        })
        .mockResolvedValueOnce({ nodes });
      await expect(readPreparedPilotPage(null, selection)).rejects.toThrow();
    }
  });
  it("requires a valid contact and never replaces a missing selected customer with another buyer", async () => {
    state.shop
      .mockResolvedValueOnce({
        customers: {
          nodes: [{ id }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      })
      .mockResolvedValueOnce({
        nodes: [{ ...detail, defaultEmailAddress: null }],
      });
    await expect(readPreparedPilotPage(null, selection)).rejects.toThrow(
      "valid name and email",
    );
  });
  it.each([
    {
      defaultEmailAddress: {
        ...detail.defaultEmailAddress,
        validFormat: false,
      },
    },
    {
      defaultEmailAddress: {
        ...detail.defaultEmailAddress,
        marketingState: "UNSUBSCRIBED",
      },
    },
    { numberOfOrders: "0" },
  ])(
    "stops if the live selected buyer becomes ineligible: %j",
    async (change) => {
      state.shop
        .mockResolvedValueOnce({
          customers: {
            nodes: [{ id }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        })
        .mockResolvedValueOnce({ nodes: [{ ...detail, ...change }] });
      await expect(readPreparedPilotPage(null, selection)).rejects.toThrow(
        "preference or purchase history changed",
      );
    },
  );
  it("rejects repeating cursors rather than looping on an incomplete batch", async () => {
    state.shop.mockResolvedValue({
      customers: {
        nodes: [],
        pageInfo: { hasNextPage: true, endCursor: "same" },
      },
    });
    await expect(readPreparedPilotPage("same", selection)).rejects.toThrow(
      "could not advance",
    );
  });
});

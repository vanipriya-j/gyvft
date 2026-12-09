import { z } from "zod";
import {
  customerPhone,
  type CustomerContactNode,
} from "@/lib/customer/customer-phone";
import { paise } from "./policy";
export const rolloutPolicyInput = z
  .object({
    businessHoldPaise: z
      .number()
      .int()
      .min(10000)
      .max(100000000)
      .default(2500000),
  })
  .strict();
export type RolloutPolicy = z.infer<typeof rolloutPolicyInput>;
export type RolloutNativeCustomer = CustomerContactNode & {
  id: string;
  displayName: string;
  numberOfOrders: string;
  tags: string[];
  defaultEmailAddress: {
    emailAddress: string;
    validFormat: boolean;
    marketingState: string;
  } | null;
  defaultAddress:
    | (NonNullable<CustomerContactNode["defaultAddress"]> & {
        company?: string | null;
      })
    | null;
  amountSpent: { amount: string; currencyCode: string };
};
export type RolloutContact = {
  customerId: string;
  name: string;
  email: string;
  phone: string | null;
  flags: string[];
  orders: number;
  lifetimePaise: number;
  currency: string;
};
export function rolloutContact(
  c: RolloutNativeCustomer,
  policy: RolloutPolicy,
): RolloutContact {
  if (!/^gid:\/\/shopify\/Customer\/\d+$/.test(c.id))
    throw Error("Invalid customer identity");
  const email = c.defaultEmailAddress?.emailAddress?.trim().toLowerCase() || "";
  const validEmail =
    c.defaultEmailAddress?.validFormat &&
    z.string().email().max(254).safeParse(email).success;
  const flags: string[] = [];
  if (!validEmail) flags.push(email ? "invalid_email" : "missing_email");
  let phone: string | null = null;
  try {
    phone = customerPhone(c) || null;
  } catch {
    flags.push("invalid_phone");
  }
  if (!phone) flags.push("missing_phone");
  const amount = paise(c.amountSpent.amount),
    orders = Number(c.numberOfOrders);
  if (!Number.isSafeInteger(orders) || orders < 0)
    throw Error("Invalid order count");
  if (c.amountSpent.currencyCode !== "INR") flags.push("currency_review");
  if (amount >= policy.businessHoldPaise) flags.push("large_total_hold");
  if (
    c.tags.some((t) =>
      /^(b2b|wholesale|gyvft-custom|gyvft-order)(?:$|[-_:])/i.test(t),
    ) ||
    c.defaultAddress?.company?.trim()
  )
    flags.push("business_review");
  return {
    customerId: c.id,
    name: c.displayName.trim() || "Unnamed customer",
    email: validEmail ? email : "",
    phone,
    flags,
    orders,
    lifetimePaise: amount,
    currency: c.amountSpent.currencyCode,
  };
}
export const isBusinessHold = (flags: string[]) =>
  flags.some((f) =>
    [
      "known_business",
      "business_review",
      "large_total_hold",
      "currency_review",
    ].includes(f),
  );
export const rolloutFlagLabels: Record<string, string> = {
  missing_email: "Email missing",
  invalid_email: "Invalid email",
  missing_phone: "Phone missing or unconfirmed",
  invalid_phone: "Invalid phone",
  known_business: "Known business customer",
  business_review: "Business details need review",
  large_total_hold: "Large purchase total – held separately",
  currency_review: "Non-INR history",
  identity_conflict: "Duplicate or conflicting identity",
};

export class RolloutBudgetPause extends Error {
  constructor() {
    super("Native read budget reached; saved progress is safe to resume.");
  }
}

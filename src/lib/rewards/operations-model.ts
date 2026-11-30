import { z } from "zod";
export const rewardTargetSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("wallet"),
      id: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
    })
    .strict(),
  z.object({ kind: z.literal("account"), id: z.string().uuid() }).strict(),
]);
export const ledgerCursorSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((v) => v.length < 19 || v <= "9223372036854775807");
export const couponCursorSchema = z
  .object({ at: z.string().datetime(), id: z.string().uuid() })
  .strict();
export type RewardTarget = z.infer<typeof rewardTargetSchema>;
export type RewardBalances = {
  earned: number;
  available: number;
  pending: number;
  reserved: number;
  spent: number;
  expired: number;
  debt: number;
  updateDue: boolean;
  lastCalculatedAt: string | null;
};
export type RewardPerson = {
  key: string;
  target: RewardTarget;
  name: string;
  email: string;
  accountEmail: string | null;
  accountId: string | null;
  isActive: boolean | null;
  walletId: string | null;
  verified: boolean;
  balances: RewardBalances;
};
export type RewardActivity = {
  id: string;
  kind: string;
  points: number;
  detail: string;
  reference: string;
  createdAt: string;
  couponCode: string | null;
  orderId: string | null;
};
export type RewardCouponHistory = {
  id: string;
  kind: string;
  code: string;
  points: number;
  minimumPaise: number;
  state: string;
  createdAt: string;
  expiresAt: string;
  checkedAt: string | null;
  orderId: string | null;
};
export type RewardActivityPage = {
  entries: RewardActivity[];
  next: string | null;
};
export type RewardCouponPage = {
  entries: RewardCouponHistory[];
  next: z.infer<typeof couponCursorSchema> | null;
};
export type RewardCustomerPage = {
  customers: RewardPerson[];
  hasMore: boolean;
};
export type RewardCustomerDetail = {
  customer: RewardPerson;
  activity: RewardActivityPage;
  coupons: RewardCouponPage;
  awaitingApproval: number;
};

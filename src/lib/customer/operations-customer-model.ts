import type { RewardTarget } from "@/lib/rewards/operations-model";
import { z } from "zod";
export const customerSortKey = z.enum([
  "recent",
  "name",
  "purchased",
  "points",
  "gifts",
  "open",
]);
export const customerSortDirection = z.enum(["asc", "desc"]);
export type CustomerSort = {
  key: z.infer<typeof customerSortKey>;
  direction: z.infer<typeof customerSortDirection>;
};
export type OperationsCustomerRow = {
  id: string;
  email: string;
  name: string;
  is_active: boolean;
  gifts: number;
  open_requests: number;
  delivered: number;
  verified_paid_paise: number;
  setup_pending: boolean;
  setup_email_state: string | null;
  setup_email_sent_at?: string | null;
  setup_email_request_id?: string | null;
  whatsapp_introduction_sent_at?: string | null;
  whatsapp_signup_sent_at?: string | null;
  wallets: number;
  rewards_available: number;
  rewards_pending: number;
  rewards_reserved: number;
  reward_update_due: boolean;
  reward_target: RewardTarget | null;
};
export type OperationsCustomerPage = {
  customers: OperationsCustomerRow[];
  hasMore: boolean;
  rewardsInstalled: boolean;
  purchases?: Record<string, PurchaseTotal>;
};
export type PurchaseTotal = {
  state: "confirmed" | "unavailable" | "sample";
  amountPaise: number | null;
  orders: number | null;
  currency: string | null;
  phone?: string | null;
};

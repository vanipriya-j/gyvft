import { z } from "zod";
export const orderReviewInput = z
  .object({
    requestId: z.string().uuid(),
    customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
    orderId: z.string().regex(/^gid:\/\/shopify\/Order\/\d+$/),
    providerHash: z.string().regex(/^[a-f0-9]{64}$/),
    decision: z.enum(["retail", "exclude"]),
    eligiblePaise: z.number().int().min(0).max(10000000000),
    reason: z.string().trim().min(8).max(500),
  })
  .strict();
export type OrderReviewInput = z.infer<typeof orderReviewInput>;
export type OrderReviewDetails = {
  orderId: string;
  customerId: string;
  name: string;
  source: string;
  paymentStatus: string;
  providerHash: string;
  policyReason: string;
  blocked: boolean;
  complete: boolean;
  originalPaise: number;
  discountPaise: number;
  includedTaxPaise: number;
  candidatePaise: number;
  availableAt: string | null;
  authorised: boolean;
  reviewed: boolean;
  ratePaise: number;
  lines: { title: string; quantity: number; originalPaise: number }[];
};
export type OrderReviewPreview = {
  token: string;
  beforeAvailable: number;
  afterAvailable: number;
  beforePending: number;
  afterPending: number;
  earnedChange: number;
  debt: number;
  decision: "retail" | "exclude";
  eligiblePaise: number;
  availableAt: string | null;
};

import { z } from "zod";
export const manualRewardSourcePrefix = "gyvft://points/";
export const isManualRewardSource = (id: string) =>
  id.startsWith(manualRewardSourcePrefix);
export const adjustmentInput = z
  .object({
    requestId: z.string().uuid(),
    customerId: z.string().regex(/^gid:\/\/shopify\/Customer\/\d+$/),
    points: z
      .number()
      .int()
      .min(-1000000)
      .max(1000000)
      .refine((v) => v !== 0),
    reason: z.string().trim().min(8).max(500),
  })
  .strict();
export type PointAdjustmentInput = z.infer<typeof adjustmentInput>;
export type PointAdjustmentPreview = {
  token: string;
  before: number;
  after: number;
  change: number;
  reserved: number;
  expiresAt: string;
};

import { z } from "zod";
export const accountMergeInput = z
  .object({
    keepId: z.string().uuid(),
    duplicateId: z.string().uuid(),
    keepEmail: z.string().trim().toLowerCase().email().max(254),
    requestId: z.string().uuid(),
  })
  .strict()
  .refine((v) => v.keepId !== v.duplicateId, {
    message: "Choose two different accounts.",
  });
export type AccountMergeInput = z.infer<typeof accountMergeInput>;
export type AccountMergePreview = {
  keep: { id: string; email: string; name: string };
  duplicate: { id: string; email: string; name: string };
  projects: number;
  invitations: number;
  heldNotifications: number;
  wallet: {
    id: string;
    available: number;
    reserved: number;
    spent: number;
  } | null;
  reverifyRewards: boolean;
  blockers: string[];
  token: string;
};

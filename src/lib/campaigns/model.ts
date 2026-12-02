import { z } from "zod";

export const campaignInput = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(3).max(100),
    subject: z
      .string()
      .trim()
      .min(3)
      .max(150)
      .regex(/^[^\r\n]+$/),
    message: z.string().trim().min(10).max(2000),
    points: z.number().int().min(1).max(1000),
    audienceCutoff: z.string().datetime({ offset: true }),
    scheduledAt: z.string().datetime({ offset: true }),
  })
  .strict()
  .refine((v) => new Date(v.audienceCutoff) <= new Date(v.scheduledAt), {
    message: "The audience cutoff must be before the send time.",
  });
export type CampaignInput = z.infer<typeof campaignInput>;
export const newYearCampaign: CampaignInput = {
  id: "c0270101-0000-4000-8000-000000000050",
  name: "New Year 2027",
  subject: "Happy New Year — 50 points, with love from Aarla",
  message:
    "Happy New Year! Thank you for being part of Aarla and GYVFT. Here’s to making every important day special—with thoughtful gifts, celebrations and the people who matter.",
  points: 50,
  audienceCutoff: "2027-01-01T00:00:00+05:30",
  scheduledAt: "2027-01-01T09:05:00+05:30",
};

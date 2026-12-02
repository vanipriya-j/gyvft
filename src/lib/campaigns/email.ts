import {
  customerEmailLayout,
  emailSections,
} from "@/lib/customer/email-layout";
import type { CampaignInput } from "./model";

export function campaignEmail(
  input: Pick<CampaignInput, "subject" | "message" | "points">,
  origin: string,
  expiresAt: string,
  tracking?: { click: string; open: string } | null,
) {
  const expiry = new Date(expiresAt).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const details = [
    {
      title: `${input.points} bonus points are yours`,
      text: `Each point is worth ₹1. Your bonus is available immediately in your connected Aarla rewards wallet. If you haven’t connected it yet, your points are set aside in GYVFT—open Rewards and verify your email to connect. Use them by ${expiry}.`,
    },
    {
      title: "A little towards your next order",
      text: "Redeem points for up to 25% of eligible Aarla order value. Choose rewards or a discount; they cannot be combined. Orders paid using reward redemptions do not earn points.",
    },
  ];
  const action = tracking?.click || new URL("/account/rewards", origin).href;
  return {
    subject: input.subject,
    text: `${input.message}\n\n${details.map((d) => `${d.title}\n${d.text}`).join("\n\n")}\n\nOpen my rewards: ${action}\n\nNeed a hand? Reply to this email.`,
    html: customerEmailLayout({
      origin,
      preheader: `${input.points} bonus points to make your next Aarla visit a little sweeter.`,
      eyebrow: "A little thank-you from Aarla",
      title: input.subject,
      intro: input.message,
      actionLabel: "Open my rewards",
      actionUrl: action,
      body: emailSections(details),
      closing: "With love, Aarla & GYVFT",
      pixel: tracking?.open,
    }),
  };
}

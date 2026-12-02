import { customerEmailLayout, emailSections } from "./email-layout";
import { rewardsPolicy } from "@/lib/rewards/policy";

export const welcomeKinds = ["aarla-welcome", "gyvft-welcome"] as const;
export type WelcomeKind = (typeof welcomeKinds)[number];
export function customerWelcomeEmail(
  kind: WelcomeKind,
  origin: string,
  tracking?: { click: string; open: string } | null,
) {
  const home = new URL("/account", origin).href;
  const rewards = new URL("/account/rewards", origin).href;
  const privacy = new URL("/privacy", origin).href;
  const rupees = (paise: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    })
      .format(paise / 100)
      .replace(/\.00$/, "");
  const subject =
    kind === "aarla-welcome"
      ? "Welcome to Aarla Rewards — your GYVFT connection"
      : "Welcome to GYVFT. Make every important day special.";
  const intro =
    kind === "aarla-welcome"
      ? `Earn 1 point for every ${rupees(rewardsPolicy.paisePerPoint)} of eligible Aarla retail spend. Each point is worth ${rupees(rewardsPolicy.pointValuePaise)} towards a future order.`
      : "A thoughtful gift starts with what matters to you. GYVFT brings your people, plans and gifts together—with Aarla to help when you need it.";
  const features =
    kind === "aarla-welcome"
      ? [
          "Open Rewards and verify your email to securely connect your Aarla rewards. Use the same email address you use for Aarla orders.",
          `See your confirmed points, pending rewards and redemption history. Eligible spend is merchandise after discounts, excluding GST, shipping and gift cards. Points become available ${rewardsPolicy.holdDays} days after successful payment. Available points expire after ${rewardsPolicy.expiryDays} days.`,
          "Shopping at Aarla? Start from GYVFT to get your personal 5% saving. The benefit is available on future shopping visits too; each single-use code lasts 24 hours.",
          "Choose either a rewards redemption or a discount for an order. They cannot be combined. Redemption is limited to 25% of eligible order value, and orders using reward redemptions do not earn points.",
        ]
      : [
          "Your people: keep useful details, likes, dislikes and gift ideas in one place.",
          "Your occasions: keep track of the days and celebrations that matter—including your own.",
          "Circles: bring family, friends, teams or communities together around shared occasions.",
          "Thoughtful gifts: share a requirement for one person, a celebration, return gifts or a team. Aarla can curate options for your brief and budget.",
          "Your gift workspace: compare options and images, discuss details, review quotes and artwork, and follow the next steps through payment and delivery.",
          "Aarla benefits: find your rewards and redemption history, or shop at Aarla with your ongoing personal 5% saving. Rewards and discounts are separate choices.",
        ];
  const label =
    kind === "aarla-welcome" ? "Open Aarla Rewards" : "Open My GYVFT";
  const url = tracking?.click || (kind === "aarla-welcome" ? rewards : home);
  const closing =
    kind === "aarla-welcome"
      ? "Your Rewards page shows what is confirmed and available, so you can choose the benefit that works for your next order."
      : "Start with one person or one occasion. You do not need to place an order to make yourself at home.";
  const text = `${intro}\n\n${features.map((f) => "• " + f).join("\n\n")}\n\n${label}: ${url}\n\n${closing}\n\nNeed a hand? Reply to this email.\nGYVFT by Aarla · Your story. Our telling.\nPrivacy: ${privacy}`;
  const rewardsTitles = [
    "Connect your rewards",
    "See what’s available",
    "Your ongoing 5% saving",
    "Choose one benefit per order",
  ];
  const sections = features.map((feature, i) => {
    const colon = feature.indexOf(":");
    return kind === "aarla-welcome"
      ? { title: rewardsTitles[i], text: feature }
      : {
          title: feature.slice(0, colon),
          text: feature.slice(colon + 1).trim(),
        };
  });
  const html = customerEmailLayout({
    origin,
    preheader: intro,
    eyebrow:
      kind === "aarla-welcome"
        ? "Your Aarla benefits"
        : "Make yourself at home",
    title:
      kind === "aarla-welcome"
        ? "Welcome to Aarla Rewards."
        : "Welcome to GYVFT.",
    intro,
    actionLabel: label,
    actionUrl: url,
    body: emailSections(sections),
    closing,
    pixel: tracking?.open,
  });
  return {
    subject,
    text,
    html,
  };
}

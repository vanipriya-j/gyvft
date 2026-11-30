import { escapeHtml } from "@/lib/security/sanitize";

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
  const subject =
    kind === "aarla-welcome"
      ? "Welcome to Aarla Rewards — your GYVFT connection"
      : "Welcome to GYVFT. Make every important day special.";
  const intro =
    kind === "aarla-welcome"
      ? "Your GYVFT account is ready. It is also your home for Aarla rewards and shopping benefits."
      : "A thoughtful gift starts with what matters to you. GYVFT brings your people, plans and gifts together—with Aarla to help when you need it.";
  const features =
    kind === "aarla-welcome"
      ? [
          "Open Rewards and verify your email to securely connect your Aarla rewards. Use the same email address you use for Aarla orders.",
          "See your confirmed points, pending rewards and redemption history. Your account shows the balance and benefits currently available to you.",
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
  const html = `<html><body style="margin:0;background:#f8f6ee;color:#24251f;font-family:Arial,sans-serif"><main style="max-width:600px;margin:24px auto;padding:28px;background:#fffdf8"><p style="color:#b91f2a;font-weight:bold;letter-spacing:2px">GYVFT <span style="color:#666;font-size:12px">BY AARLA</span></p><h1 style="font-family:Georgia,serif;font-weight:normal;font-size:30px">${escapeHtml(subject)}</h1><p style="line-height:1.6">${escapeHtml(intro)}</p>${features.map((f) => `<p style="line-height:1.6;margin:18px 0">${escapeHtml(f)}</p>`).join("")}<p style="margin:28px 0"><a href="${escapeHtml(url)}" style="background:#b91f2a;color:white;padding:14px 20px;text-decoration:none;border-radius:6px;display:inline-block">${label}</a></p><p style="line-height:1.6">${escapeHtml(closing)}</p><p style="line-height:1.6">Need a hand? Reply to this email.</p><p style="color:#666;font-size:12px">GYVFT by Aarla · Your story. Our telling.<br><a href="${escapeHtml(privacy)}">Privacy</a></p></main></body></html>`;
  return {
    subject,
    text,
    html: tracking
      ? html.replace(
          "</main>",
          `<img src="${escapeHtml(tracking.open)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px"/></main>`,
        )
      : html,
  };
}

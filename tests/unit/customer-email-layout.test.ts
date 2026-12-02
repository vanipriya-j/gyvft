import { describe, expect, it } from "vitest";
import { setupInvitationEmail } from "@/lib/customer/email-layout";
import { customerWelcomeEmail } from "@/lib/customer/welcome-email";
import { rewardsPolicy } from "@/lib/rewards/policy";

describe("customer email presentation", () => {
  const origin = "https://www.gyvft.com";
  it("keeps all three emails readable with small real logos and email-safe tables", () => {
    for (const email of [
      setupInvitationEmail(
        `${origin}/account/login?reset=fixture&setup=1`,
        "9 December 2026",
        origin,
      ),
      customerWelcomeEmail("gyvft-welcome", origin),
      customerWelcomeEmail("aarla-welcome", origin),
    ]) {
      expect(email.html).toContain('role="presentation"');
      expect(email.html).toContain("max-width:600px");
      expect(email.html).toContain('width="100" height="26" alt="GYVFT"');
      expect(email.html).toContain('width="78" height="17" alt="Aarla"');
      expect(email.html).not.toContain("<main");
    }
  });
  it("escapes the setup URL and preserves independent click and open tracking", () => {
    const invite = setupInvitationEmail(
      `${origin}/account/login?reset=fixture&setup=1`,
      "9 December",
      origin,
    );
    expect(invite.html).toContain("reset=fixture&amp;setup=1");
    const tracking = {
      click: `${origin}/api/email-tracking/c.fixture`,
      open: `${origin}/api/email-tracking/o.fixture`,
    };
    const mail = customerWelcomeEmail("aarla-welcome", origin, tracking);
    expect(mail.html).toContain(tracking.click);
    expect(mail.html).toContain(tracking.open);
  });
  it("explains the actual earning policy without promising an unenabled bonus", () => {
    const mail = customerWelcomeEmail("aarla-welcome", origin);
    expect(mail.text).toContain(`₹${rewardsPolicy.paisePerPoint / 100}`);
    expect(mail.text).toContain(
      `Each point is worth ₹${rewardsPolicy.pointValuePaise / 100}`,
    );
    expect(mail.text).toContain(
      `${rewardsPolicy.holdDays} days after successful payment`,
    );
    expect(mail.text).toContain("excluding GST, shipping and gift cards");
    expect(mail.text).toContain(`${rewardsPolicy.expiryDays} days`);
    expect(mail.text).not.toMatch(/joining bonus|50 points/i);
  });
});

import { it, expect } from "vitest";
import {
  customerWhatsAppMessage,
  whatsAppDraftUrl,
} from "@/lib/customer/whatsapp-messages";
const customer = {
  name: "Rema",
  email: "rema@example.test",
  setup_pending: true,
};
it("introduces the benefits without an outdated cohort claim and uses the prepared email", () => {
  const intro = customerWhatsAppMessage("introduction", customer);
  expect(intro).toMatch(/^Hello Rema!/);
  expect(intro).toContain("Thank you");
  expect(intro).toContain("Aarla Rewards");
  expect(intro).toContain("One place for all your gifting");
  expect(intro).not.toContain("chosen");
  expect(intro).not.toContain("20 Aarla");
  expect(intro).toContain("I’ll send your invitation shortly!");
  expect(customerWhatsAppMessage("signup", customer)).toContain(customer.email);
  expect(customerWhatsAppMessage("signup", customer)).not.toContain(
    "mode=signup",
  );
  expect(
    customerWhatsAppMessage("signup", { ...customer, setup_pending: false }),
  ).toContain("/account/login");
});
it("opens a correctly encoded draft with an Indian or international number, or the contact picker", () => {
  const text = "Hello Rema! a&b?\n+ 5%";
  const local = new URL(whatsAppDraftUrl(text, "98765 43210"));
  expect(local.host).toBe("api.whatsapp.com");
  expect(local.pathname).toBe("/send");
  expect(local.searchParams.get("phone")).toBe("919876543210");
  expect(local.searchParams.get("text")).toBe(text);
  expect(
    new URL(whatsAppDraftUrl(text, "09876543210")).searchParams.get("phone"),
  ).toBe("919876543210");
  expect(
    new URL(whatsAppDraftUrl(text, "0091 9876543210")).searchParams.get(
      "phone",
    ),
  ).toBe("919876543210");
  expect(
    new URL(whatsAppDraftUrl(text, "+44 7700 900123")).searchParams.get(
      "phone",
    ),
  ).toBe("447700900123");
  const picker = new URL(whatsAppDraftUrl(text, ""));
  expect(picker.pathname).toBe("/send");
  expect(picker.searchParams.has("phone")).toBe(false);
  expect(picker.searchParams.get("text")).toBe(text);
  expect(() => whatsAppDraftUrl(text, "javascript:alert(1)")).toThrow(
    "valid mobile",
  );
  expect(() => whatsAppDraftUrl(text, "+91")).toThrow("country code");
});
it("bypasses the corrupting shortcut and preserves emoji, newlines and edited Unicode text", () => {
  for (const message of [
    customerWhatsAppMessage("introduction", customer),
    customerWhatsAppMessage("signup", customer),
    "Hi Sheetal! 💛\n\n🎁 Aarla Rewards\n✨ All your gifting\n👩🏽‍💻 குடும்பம் – Café & 5% + together? #GYVFT",
  ]) {
    const link = whatsAppDraftUrl(message, "9876543210");
    expect(link).toMatch(/^https:\/\/api\.whatsapp\.com\/send\?/);
    expect(link).not.toContain("wa.me");
    expect(link).not.toMatch(/%EF%BF%BD|\uFFFD|\+/i);
    expect(new URL(link).searchParams.get("text")).toBe(message);
    expect(link).toContain("%F0%9F");
    expect(link).toContain("%0A%0A");
  }
});

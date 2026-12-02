export type WhatsAppMessageKind = "introduction" | "signup";
export function customerWhatsAppMessage(
  kind: WhatsAppMessageKind,
  customer: { name: string; email: string; setup_pending: boolean },
) {
  const name = customer.name.trim() || "there";
  if (kind === "introduction")
    return `Hello ${name}! Thank you for all the love and support you’ve shown Aarla 💛\n\nWe’re introducing GYVFT by Aarla, bringing you two things:\n\n🎁 Aarla Rewards\nEarn points on eligible Aarla purchases and redeem them towards future orders—a little thank-you for shopping with us.\n\n✨ One place for all your gifting\nKeep track of important occasions, plan your celebrations and let us help with your gifting requirements—from remembering the day to finding something thoughtful.\n\nWe’re starting with 20 Aarla customers, and I’d love for you to try it. I’ll send your invitation shortly!`;
  return customer.setup_pending
    ? `Hi ${name}, your GYVFT account is ready to set up 🎁\n\nOpen the invitation email from GYVFT by Aarla, tap “Set up my GYVFT account”, and choose your password. The invitation is valid for seven days.\n\nUse ${customer.email} to sign in to the account we’ve prepared for you. You can then connect your Aarla Rewards and explore GYVFT at your own pace.\n\nCan’t find the email? Check Spam or Promotions, or reply here and we’ll help.`
    : `Hi ${name}! You can sign in to your GYVFT account using ${customer.email}:\nhttps://www.gyvft.com/account/login\n\nYour people, occasions, gifts and Aarla benefits are all there. If you need a new password, choose “Forgot password” on the sign-in page.`;
}
export function whatsAppPhoneNumber(phone: string) {
  const raw = phone.trim();
  let number = "";
  if (raw) {
    if (!/^[+\d\s().-]+$/.test(raw))
      throw Error(
        "Enter a valid mobile number, or leave it blank to choose a contact in WhatsApp.",
      );
    number = raw.replace(/\D/g, "");
    const international = raw.startsWith("+") || number.startsWith("00");
    if (number.startsWith("00")) number = number.slice(2);
    if (!international && /^0[6-9]\d{9}$/.test(number))
      number = number.slice(1);
    if (!international && number.length === 10) number = "91" + number;
    if (!/^[1-9]\d{7,14}$/.test(number))
      throw Error(
        "Use 10 digits for India, or include the country code for an international number.",
      );
  }
  return number;
}
export function whatsAppDraftUrl(message: string, phone: string) {
  const number = whatsAppPhoneNumber(phone);
  // wa.me's redirect replaces Unicode emoji with U+FFFD. Go directly to send,
  // using percent-encoded UTF-8 (including %20 spaces) for app handoffs.
  return `https://api.whatsapp.com/send?${number ? `phone=${number}&` : ""}text=${encodeURIComponent(message)}`;
}

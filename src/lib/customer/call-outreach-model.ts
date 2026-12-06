import { z } from "zod";

export const callTemplate = z.enum(["initial_followup", "order_feedback"]);
export type CallTemplate = z.infer<typeof callTemplate>;
export const callOutcome = z.enum([
  "registered",
  "signup_help",
  "gifting_interest",
  "positive_feedback",
  "needs_help",
  "call_back",
  "no_answer",
  "wrong_number",
  "not_interested",
  "note",
]);
export type CallOutcome = z.infer<typeof callOutcome>;
export const outcomeLabels: Record<CallOutcome, string> = {
  registered: "Already registered",
  signup_help: "Help with signup",
  gifting_interest: "Interested in gifting",
  positive_feedback: "Happy with order",
  needs_help: "Needs help",
  call_back: "Call back",
  no_answer: "No answer",
  wrong_number: "Wrong number",
  not_interested: "Not interested",
  note: "Note",
};
export const templateOutcomes: Record<CallTemplate, CallOutcome[]> = {
  initial_followup: [
    "registered",
    "signup_help",
    "gifting_interest",
    "call_back",
    "no_answer",
    "wrong_number",
    "not_interested",
  ],
  order_feedback: [
    "positive_feedback",
    "needs_help",
    "gifting_interest",
    "call_back",
    "no_answer",
    "wrong_number",
    "not_interested",
  ],
};
export type CallProduct = { title: string; quantity: number };
export type CallHistory = {
  id: string;
  template: CallTemplate;
  outcome: CallOutcome;
  recordedAt: string;
  operator: string;
  basis: string;
  notes?: string;
};
export type CallOutreach = {
  template: CallTemplate;
  eligible: boolean;
  canRecord: boolean;
  reason: string | null;
  basis: string | null;
  dueAt: string | null;
  emailSentAt: string | null;
  products: CallProduct[];
  purchaseWarning: string | null;
  order: { id: string; name: string; deliveredAt: string } | null;
  script: string;
  history: CallHistory[];
};
export const DAY = 86_400_000;
export function followupDue(sentAt: string | null, now: number) {
  if (!sentAt) return null;
  const due = Date.parse(sentAt) + 4 * DAY;
  return { dueAt: new Date(due).toISOString(), eligible: now >= due };
}
export function feedbackWindow(deliveredAt: string, now: number) {
  const age = now - Date.parse(deliveredAt);
  return Number.isFinite(age) && age >= DAY && age <= 7 * DAY;
}
export function callScript(input: {
  template: CallTemplate;
  name: string;
  caller: string;
  products: CallProduct[];
  whatsapp: boolean;
  email?: boolean;
  registered: boolean;
  order?: { name: string } | null;
}) {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  const opening = `Hi ${first}, this is ${input.caller} calling from Aarla.`;
  const product = (
    input.products.find((p) => /dabara|framed|journey/i.test(p.title)) ||
    input.products.find((p) => p.title.trim())
  )?.title;
  if (input.template === "order_feedback")
    return [
      `${opening} I’m calling about your recent order ${input.order?.name || "[order number]"}${product ? `, including ${product}` : input.order ? "" : ", including [items ordered]"}.`,
      "I wanted to check how you liked your order. Was everything as you expected, and is there anything we can help with?",
      "If you have any upcoming gifting requirements at home or at work, we’d love to help. We design, customise and curate gifts for family occasions, return gifts, corporate events, employee and client gifting.",
      "Thank you for supporting Aarla. Please save my number so you can reach out to me directly.",
    ].join("\n\n");
  return [
    `${opening}${product ? ` You’ve previously ordered from us, including ${product}.` : " Thank you for your support for Aarla."}`,
    input.email !== false
      ? `We recently sent you ${input.whatsapp ? "a WhatsApp message and an email" : "an email"} about GYVFT, our new gifting and rewards platform.`
      : input.whatsapp
        ? "We recently sent you a WhatsApp message about GYVFT, our new gifting and rewards platform."
        : "We’re introducing GYVFT, our new gifting and rewards platform.",
    input.registered
      ? "Your GYVFT account is set up. Have you had a chance to explore your Aarla rewards and gifting benefits?"
      : "As an existing Aarla customer, we’d love for you to register on gyvft.com and start enjoying your rewards and exclusive benefits.",
    "Also, if you have any upcoming gifting requirements, either at home or at your workplace, please do reach out to us.",
    "We design, customise and curate gifts for family occasions, return gifts, corporate events, employee and client gifting.",
    input.registered
      ? "Is there anything I can help you with on GYVFT?"
      : "Have you had a chance to register on GYVFT yet? I can help you get started.",
    "And please save my number so you can reach out to me directly for any future gifting requirements.",
  ].join("\n\n");
}

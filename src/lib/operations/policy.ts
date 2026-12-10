const requestReads = new Set([
  "customer_outreach",
  "confirmed_outreach",
  "snapshot",
  "list",
  "detail",
  "directory",
  "customer_accounts",
  "customer_gifts",
  "customer_purchases",
  "conversion_report",
  "onboarding_report",
  "circle_organisations",
  "aarla_savings_status",
  "notification_status",
  "shipping_detail",
  "shipping_settings_status",
  "email_reports_status",
  "mcp_status",
]);
const requestWrites = new Set([
  "record_customer_outreach",
  "reply",
  "publish",
  "convert",
  "progress",
  "payment",
  "reject_payment",
  "instructions",
  "task",
  "internal_note",
  "save_approval_draft",
  "feature_photo",
  "feature_testimonial",
  "publish_saved_approval",
  "record_offline_approval",
  "request_customer_payment",
  "shopify_customer",
  "shopify_order",
  "retry_notifications",
  "save_option_draft",
  "publish_option_draft",
  "publish_gift_option",
  "gift_visibility",
  "whatsapp_mark_sent",
  "verify_circle_organisation",
  "shipping_plan",
  "shipping_save",
  "shipping_archive",
  "shipping_manual",
  "shipping_book",
  "shipping_refresh",
  "shipping_pickup",
]);
const rewardReads = new Set([
  "invitation_status",
  "invitation_preview",
  "rollout_status",
  "rollout_report",
  "status",
  "customers",
  "customer",
  "activity",
  "coupons",
  "sources",
  "adjustment_status",
  "order_review_details",
  "order_review_preview",
  "adjustment_preview",
  "zero_customers",
  "zero_preview",
]);
const rewardWrites = new Set([
  "order_review_apply",
  "adjustment_apply",
  "zero_apply",
  "review",
  "sync",
  "reconcile",
]);
export function operationsPolicy(area: string, op: string) {
  if (area === "requests")
    return {
      owner:
        [
          "mcp_status",
          "shipping_settings_status",
          "email_reports_status",
        ].includes(op) ||
        (!requestReads.has(op) && !requestWrites.has(op)),
      write: !requestReads.has(op),
    };
  if (area === "rewards")
    return {
      owner: !rewardReads.has(op) && !rewardWrites.has(op),
      write: !rewardReads.has(op),
    };
  if (area === "intake")
    return {
      owner: !["status", "customers", "create", "send_setup_email"].includes(
        op,
      ),
      write: !["status", "customers", "merge_preview"].includes(op),
    };
  if (area === "report") return { owner: false, write: false };
  if (area === "team")
    return { owner: true, write: !["status", "activity"].includes(op) };
  if (area === "campaigns")
    return {
      owner: op !== "status",
      write: !["status", "preview"].includes(op),
    };
  if (area === "customer-pilot") return { owner: true, write: op === "apply" };
  return { owner: true, write: true };
}
// Only fixed, non-secret fields enter the access log. No free text, files, passwords, tokens or complete request bodies.
export function operationAuditData(body: Record<string, unknown>) {
  const targets: Record<string, string> = {},
    summary: Record<string, string | number | boolean> = {};
  for (const source of [body, body.input, body.customer]) {
    if (!source || typeof source !== "object" || Array.isArray(source))
      continue;
    for (const [key, v] of Object.entries(source)) {
      if (
        [
          "id",
          "project_id",
          "projectId",
          "account_id",
          "accountId",
          "customerId",
          "shopifyCustomerId",
          "orderId",
          "order_id",
          "option_id",
          "shipment_id",
          "user_id",
          "request_id",
          "requestId",
          "payment_id",
          "approval_id",
          "draft_id",
          "coupon_id",
          "grant_id",
          "photo_id",
          "circle_id",
          "organisation_id",
        ].includes(key) &&
        typeof v === "string" &&
        (/^[a-f0-9-]{36}$/i.test(v) ||
          /^gid:\/\/shopify\/(Customer|Order)\/\d+$/.test(v))
      )
        targets[key] = v;
      if (
        [
          "points",
          "eligiblePaise",
          "amount_paise",
          "total_paise",
          "stage",
          "hidden",
          "enabled",
          "featured",
          "active",
          "alreadyApplied",
          "duplicate",
          "createdAccount",
          "beforeAvailable",
          "afterAvailable",
          "beforePending",
          "afterPending",
          "earnedChange",
          "quantity",
        ].includes(key) &&
        (typeof v === "boolean" ||
          (typeof v === "number" && Number.isSafeInteger(v)))
      )
        summary[key] = v;
      if (
        ["decision", "kind", "status"].includes(key) &&
        typeof v === "string" &&
        /^[a-z_]{1,30}$/.test(v)
      )
        summary[key] = v;
    }
  }
  return { targets, summary };
}

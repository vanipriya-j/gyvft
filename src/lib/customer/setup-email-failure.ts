/** Safe operator guidance. Never echo provider bodies, email addresses or setup tokens. */
export function setupEmailFailure(error: unknown) {
  const details =
    error && typeof error === "object"
      ? (error as Record<string, unknown>)
      : {};
  const code =
    typeof details.code === "string" &&
    /^EMAIL_(?:HTTP_\d{3}|NOT_CONFIGURED|RESPONSE_UNCERTAIN|NETWORK_UNCERTAIN|TIMEOUT)$/.test(
      details.code,
    )
      ? details.code
      : "EMAIL_SETUP_UNCONFIRMED";
  const provider =
    typeof details.providerCode === "string" ? details.providerCode : "";
  if (provider === "daily_quota_exceeded")
    return {
      code: "EMAIL_DAILY_QUOTA",
      message:
        "Resend’s daily sending allowance has been reached. Retry this email after the allowance resets or the email plan is updated.",
    };
  if (provider === "monthly_quota_exceeded")
    return {
      code: "EMAIL_MONTHLY_QUOTA",
      message:
        "Resend’s monthly sending allowance has been reached. The email plan or allowance needs attention before retrying.",
    };
  if (
    [
      "invalid_api_key",
      "missing_api_key",
      "restricted_api_key",
      "invalid_access",
    ].includes(provider) ||
    code === "EMAIL_NOT_CONFIGURED" ||
    code === "EMAIL_HTTP_401"
  )
    return {
      code: "EMAIL_CREDENTIAL_REJECTED",
      message:
        "The email sending credential is missing or was rejected. Check the sending connection before retrying this email.",
    };
  if (provider === "invalid_idempotent_request")
    return {
      code: "EMAIL_RETRY_CONFLICT",
      message:
        "Resend reports that this retry differs from the earlier attempt. Check that attempt before starting a new email.",
    };
  if (code === "EMAIL_HTTP_403")
    return {
      code,
      message:
        "Resend rejected the sender or its sending permissions. Check the verified sender and email connection before retrying.",
    };
  if (
    code === "EMAIL_HTTP_429" ||
    provider === "concurrent_idempotent_requests"
  )
    return {
      code,
      message:
        "The email service is busy. Wait briefly, then retry this same email.",
    };
  if (code === "EMAIL_HTTP_400" || code === "EMAIL_HTTP_422")
    return {
      code,
      message:
        "Resend rejected the email address or message. Check the recipient and sender details before retrying.",
    };
  return {
    code,
    message:
      "The setup email could not be confirmed. Retry this same email; the customer account is unchanged.",
  };
}

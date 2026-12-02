import "server-only";

export class NotificationTransportError extends Error {
  constructor(
    public code: string,
    public retryable = false,
    public providerCode?: string,
  ) {
    super(code);
  }
}
export async function sendNotificationEmail(input: {
  id: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  tags?: { name: string; value: string }[];
}) {
  const token = process.env.RESEND_API_KEY?.trim();
  if (!token) throw new NotificationTransportError("EMAIL_NOT_CONFIGURED");
  const from = process.env.RESEND_FROM_EMAIL?.trim() || "aarla@aarla.in";
  // Customer updates require a verified sender. No testing-domain fallback.
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `gyvft-notification-${input.id}`,
      },
      body: JSON.stringify({
        from: `${process.env.RESEND_FROM_NAME?.trim() || "GYVFT by Aarla"} <${from}>`,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
        ...(input.tags ? { tags: input.tags } : {}),
      }),
    });
  } catch (error) {
    throw new NotificationTransportError(
      error instanceof Error &&
        ["AbortError", "TimeoutError"].includes(error.name)
        ? "EMAIL_TIMEOUT"
        : "EMAIL_NETWORK_UNCERTAIN",
      true,
    );
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Retain only known provider codes, never raw messages containing customer details.
    const known = [
      "daily_quota_exceeded",
      "monthly_quota_exceeded",
      "rate_limit_exceeded",
      "invalid_api_key",
      "missing_api_key",
      "restricted_api_key",
      "invalid_access",
      "validation_error",
      "invalid_from_address",
      "invalid_idempotent_request",
      "concurrent_idempotent_requests",
    ];
    const providerCode =
      typeof data.name === "string" && known.includes(data.name)
        ? data.name
        : undefined;
    throw new NotificationTransportError(
      `EMAIL_HTTP_${response.status}`,
      !["daily_quota_exceeded", "monthly_quota_exceeded"].includes(
        providerCode || "",
      ) &&
        (response.status === 429 ||
          response.status >= 500 ||
          providerCode === "concurrent_idempotent_requests"),
      providerCode,
    );
  }
  if (typeof data.id !== "string" || !data.id)
    throw new NotificationTransportError("EMAIL_RESPONSE_UNCERTAIN", true);
  return data.id as string;
}

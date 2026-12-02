import "server-only";
/** Freeze the complete wire body in storage before calling this function. */
export async function sendCampaignBatch(
  id: string,
  payload: unknown,
): Promise<string[]> {
  if (!Array.isArray(payload) || !payload.length || payload.length > 100)
    throw Error("CAMPAIGN_EMAIL_INVALID_BATCH");
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw Error("CAMPAIGN_EMAIL_NOT_CONFIGURED");
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "X-Batch-Validation": "strict",
        "Idempotency-Key": `gyvft-campaign-${id}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw Error("CAMPAIGN_EMAIL_NETWORK_UNCERTAIN");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(`CAMPAIGN_EMAIL_HTTP_${response.status}`);
  if (
    !Array.isArray(data?.data) ||
    data.data.length !== payload.length ||
    !data.data.every(
      (r: unknown) =>
        r &&
        typeof r === "object" &&
        "id" in r &&
        typeof r.id === "string" &&
        r.id,
    )
  )
    throw Error("CAMPAIGN_EMAIL_RESPONSE_UNCERTAIN");
  if (
    new Set(data.data.map((r: { id: string }) => r.id)).size !== payload.length
  )
    throw Error("CAMPAIGN_EMAIL_RESPONSE_UNCERTAIN");
  return data.data.map((r: { id: string }) => r.id);
}

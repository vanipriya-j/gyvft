import { Resend } from "resend";
import { saveCustomerMailEvent } from "@/lib/customer/mail-events";
import { emailReportSigningSecret } from "@/lib/customer/email-report-settings";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (
    !request.headers.get("svix-id") ||
    !request.headers.get("svix-timestamp") ||
    !request.headers.get("svix-signature")
  )
    return Response.json({ ok: false }, { status: 400 });
  try {
    assertPublicFormRateLimit({
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown",
      formKey: "email-provider-events",
      limit: 300,
      windowMs: 60000,
    });
  } catch {
    return Response.json({ ok: false }, { status: 429 });
  }
  let secret: string | null;
  try {
    secret = await emailReportSigningSecret();
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
  if (!secret) return Response.json({ ok: false }, { status: 503 });
  let event: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ ok: false }, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        return Response.json({ ok: false }, { status: 413 });
      }
      chunks.push(value);
    }
    event = new Resend("webhook-verification-only").webhooks.verify({
      payload: Buffer.concat(chunks).toString("utf8"),
      webhookSecret: secret,
      headers: {
        id: request.headers.get("svix-id") || "",
        timestamp: request.headers.get("svix-timestamp") || "",
        signature: request.headers.get("svix-signature") || "",
      },
    });
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  try {
    await saveCustomerMailEvent(event);
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  } // Provider retries, never falsely acknowledge a lost callback.
}

import { deliverWelcomeEmails } from "@/lib/customer/onboarding";
import { equalSecret } from "@/services/notifications/security";
import { logger } from "@/lib/logging/logger";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (
    !secret ||
    !equalSecret(request.headers.get("authorization") || "", `Bearer ${secret}`)
  )
    return Response.json({ ok: false }, { status: 401 });
  try {
    return Response.json(
      { ok: true, ...(await deliverWelcomeEmails()) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    logger.warn("Welcome email recovery failed", {
      code: "WELCOME_RECOVERY_FAILED",
    });
    return Response.json({ ok: false }, { status: 503 });
  }
}

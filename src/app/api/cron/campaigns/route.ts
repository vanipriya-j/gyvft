import { processCampaigns } from "@/lib/campaigns/service";
import { equalSecret } from "@/services/notifications/security";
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
      { ok: true, ...(await processCampaigns()) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}

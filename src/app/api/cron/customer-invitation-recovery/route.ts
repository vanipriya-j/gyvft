import { processRolloutInvitations } from "@/lib/customer/rollout-invitations";
import { equalSecret } from "@/services/notifications/security";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    !equalSecret(
      request.headers.get("authorization") || "",
      `Bearer ${process.env.CRON_SECRET}`,
    )
  )
    return Response.json({ ok: false }, { status: 401 });
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(
      { ok: true, result: await processRolloutInvitations() },
      { headers },
    );
  } catch {
    return Response.json(
      {
        ok: false,
        message:
          "Invitation processing paused; saved recipients and retry references are preserved.",
      },
      { status: 503, headers },
    );
  }
}

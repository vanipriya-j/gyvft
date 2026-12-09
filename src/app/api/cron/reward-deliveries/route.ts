import { equalSecret } from "@/services/notifications/security";
import { clientRolloutReady } from "@/lib/rewards/client-rollout";
import { refreshDeliveryHolds } from "@/lib/rewards/delivery-scan";
import { reconcileDueRewards } from "@/lib/rewards/service";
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
  if (!(await clientRolloutReady()))
    return Response.json(
      { ok: true, skipped: "Client import has not been activated" },
      { headers },
    );
  try {
    const started = Date.now();
    const deliveries = await refreshDeliveryHolds(30000);
    const balances = await reconcileDueRewards(
      30,
      Math.max(0, 45000 - (Date.now() - started)),
    );
    return Response.json({ ok: true, deliveries, balances }, { headers });
  } catch {
    return Response.json(
      {
        ok: false,
        message:
          "Delivery scan could not complete. Pending rewards were not released without confirmation.",
      },
      { status: 503, headers },
    );
  }
}

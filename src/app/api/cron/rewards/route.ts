import { equalSecret } from "@/services/notifications/security";
import { rewardsReady, rewardSettings } from "@/lib/rewards/store";
import { syncRewardOrders } from "@/lib/rewards/sync";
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
  if (!(await rewardsReady()))
    return Response.json(
      { ok: true, skipped: "Rewards setup pending" },
      { headers },
    );
  const settings = await rewardSettings();
  try {
    const started = Date.now();
    // Deployment does not start a new historical import while the owner keeps the programme off.
    // Existing reservations and authorised pending points still reconcile when paused.
    const orders =
      settings.enabled ||
      (settings.client_import_enabled && settings.client_scan_completed_at)
        ? await syncRewardOrders(20000)
        : { skipped: "Rewards programme paused" };
    const coupons = await reconcileDueRewards(
      20,
      Math.max(0, 35000 - (Date.now() - started)),
    );
    return Response.json({ ok: true, coupons, orders }, { headers });
  } catch {
    return Response.json(
      { ok: false, message: "Rewards reconciliation needs Operations review." },
      { status: 503, headers },
    );
  }
}

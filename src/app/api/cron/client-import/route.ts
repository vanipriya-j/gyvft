import { equalSecret } from "@/services/notifications/security";
import {
  clientRolloutReady,
  processClientRollout,
} from "@/lib/rewards/client-rollout";
import { rewardSettings } from "@/lib/rewards/store";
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
  if (
    !(await clientRolloutReady()) ||
    !(await rewardSettings()).client_import_enabled
  )
    return Response.json(
      { ok: true, skipped: "Client import not active" },
      { headers },
    );
  try {
    return Response.json(
      { ok: true, result: await processClientRollout(30000) },
      { headers },
    );
  } catch {
    return Response.json(
      {
        ok: false,
        message: "Import continuation paused; saved progress is retained.",
      },
      { status: 503, headers },
    );
  }
}

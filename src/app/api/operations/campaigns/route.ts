import { z } from "zod";
import { validSetupSecret } from "@/lib/security/setup-secret";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
import { customerJson, customerReply } from "@/lib/customer/api";
import { AppError } from "@/lib/errors/app-error";
import { MigrationPreconditionError } from "@/lib/database/migrations";
import { campaignInput } from "@/lib/campaigns/model";
import {
  activateCampaigns,
  campaignReport,
  previewCampaign,
  scheduleCampaign,
  cancelCampaign,
  processCampaigns,
} from "@/lib/campaigns/service";
export const runtime = "nodejs";
export const maxDuration = 60;
const command = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("status"),
      id: z.string().uuid().optional(),
      page: z.number().int().min(0).max(10000).default(0),
    })
    .strict(),
  z.object({ op: z.literal("setup"), confirm: z.literal(true) }).strict(),
  z.object({ op: z.literal("preview"), input: campaignInput }).strict(),
  z
    .object({
      op: z.literal("schedule"),
      input: campaignInput,
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("cancel"),
      id: z.string().uuid(),
      confirm: z.literal(true),
    })
    .strict(),
  z.object({ op: z.literal("recover"), confirm: z.literal(true) }).strict(),
]);
export async function POST(request: Request) {
  try {
    assertPublicFormRateLimit({
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown",
      formKey: "campaign-operations",
      limit: 80,
      windowMs: 60000,
    });
    if (!validSetupSecret(request.headers.get("x-setup-secret")))
      return customerReply(
        { ok: false, message: "Operator access required." },
        401,
      );
    const body = command.parse(await customerJson(request, 10000));
    const result =
      body.op === "status"
        ? await campaignReport(body.id, body.page)
        : body.op === "setup"
          ? await activateCampaigns()
          : body.op === "preview"
            ? await previewCampaign(body.input)
            : body.op === "schedule"
              ? await scheduleCampaign(body.input)
              : body.op === "cancel"
                ? await cancelCampaign(body.id)
                : await processCampaigns();
    return customerReply({ ok: true, result });
  } catch (e) {
    if (e instanceof MigrationPreconditionError)
      return customerReply({ ok: false, message: e.message }, 409);
    if (e instanceof AppError)
      return customerReply({ ok: false, message: e.message }, e.status);
    if (e instanceof z.ZodError)
      return customerReply(
        { ok: false, message: "Check the campaign fields." },
        400,
      );
    return customerReply(
      {
        ok: false,
        message:
          "Campaign action could not be confirmed. Refresh before retrying.",
      },
      503,
    );
  }
}

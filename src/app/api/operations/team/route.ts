import { NextResponse } from "next/server";
import { z } from "zod";
import { validSetupSecret } from "@/lib/security/setup-secret";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
import { customerJson, customerReply } from "@/lib/customer/api";
import { AppError } from "@/lib/errors/app-error";
import {
  assertOperationsOrigin,
  operationsHandler,
} from "@/lib/operations/access";
import { operationsAccessReady } from "@/lib/operations/session";
import {
  bootstrapOperations,
  operationsTeam,
  createOperationsUser,
  resetOperationsUser,
  setOperationsUserActive,
  operationsActivity,
} from "@/lib/operations/accounts";
import {
  staffInput,
  staffPassword,
  opsCookie,
  opsCookieOptions,
  publicActor,
} from "@/lib/operations/model";
export const runtime = "nodejs";
export const maxDuration = 60;
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("status") }).strict(),
  staffInput.extend({ op: z.literal("create") }).strict(),
  z
    .object({
      op: z.literal("reset"),
      id: z.string().uuid(),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("active"),
      id: z.string().uuid(),
      active: z.boolean(),
      confirm: z.literal(true),
    })
    .strict(),
  z
    .object({
      op: z.literal("activity"),
      userId: z.string().uuid().nullable().default(null),
      outcome: z
        .enum(["started", "completed", "rejected", "unconfirmed"])
        .nullable()
        .default(null),
      page: z.number().int().min(0).max(10000).default(0),
    })
    .strict(),
]);
async function handle(request: Request) {
  try {
    const b = command.parse(await customerJson(request, 8192));
    if (b.op === "status") {
      const installed = await operationsAccessReady();
      const users = installed ? await operationsTeam() : [];
      return customerReply({
        ok: true,
        installed,
        needsOwnerSetup: !users.some((u) => u.role === "owner"),
        users,
      });
    }
    if (!(await operationsAccessReady()))
      throw new AppError(
        "SETUP_REQUIRED",
        "Enable individual Operations access first.",
      );
    const result =
      b.op === "create"
        ? await createOperationsUser(b)
        : b.op === "reset"
          ? await resetOperationsUser(b.id)
          : b.op === "active"
            ? await setOperationsUserActive(b.id, b.active)
            : await operationsActivity(b);
    return customerReply({ ok: true, result });
  } catch (e) {
    return customerReply(
      {
        ok: false,
        message:
          e instanceof AppError
            ? e.message
            : e instanceof z.ZodError
              ? e.issues[0]?.message
              : "The team action could not be confirmed. Refresh the list before retrying.",
      },
      e instanceof AppError ? e.status : e instanceof z.ZodError ? 400 : 503,
    );
  }
}
const protectedPost = operationsHandler("team", handle);
export async function POST(request: Request) {
  try {
    // A separate, explicit first-owner activation. It never runs as part of normal sign-in.
    const raw = (await customerJson(request.clone(), 8192)) as Record<
      string,
      unknown
    >;
    if (raw?.op !== "bootstrap") return protectedPost(request);
    assertOperationsOrigin(request, true);
    assertPublicFormRateLimit({
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown",
      formKey: "ops-first-owner",
      limit: 5,
      windowMs: 60000,
    });
    if (!validSetupSecret(request.headers.get("x-setup-secret")))
      return customerReply(
        {
          ok: false,
          message:
            "Owner recovery access is required for first-time activation.",
        },
        401,
      );
    const input = staffInput
      .extend({
        op: z.literal("bootstrap"),
        password: staffPassword,
        staff: z.array(staffInput).max(10).default([]),
        confirm: z.literal(true),
      })
      .strict()
      .parse(raw);
    const result = await bootstrapOperations(input);
    const response = NextResponse.json(
      { ok: true, actor: publicActor(result.actor), prepared: result.prepared },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(opsCookie, result.token, opsCookieOptions);
    return response;
  } catch (e) {
    return customerReply(
      {
        ok: false,
        message:
          e instanceof AppError
            ? e.message
            : e instanceof z.ZodError
              ? e.issues[0]?.message
              : "Team activation could not be confirmed. Try your owner login before starting again.",
      },
      e instanceof AppError ? e.status : e instanceof z.ZodError ? 400 : 503,
    );
  }
}

import { getSql } from "@/lib/database/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
import { customerJson, customerReply } from "@/lib/customer/api";
import { AppError } from "@/lib/errors/app-error";
import { assertOperationsOrigin } from "@/lib/operations/access";
import {
  operationsAccessReady,
  operationsIdentity,
} from "@/lib/operations/session";
import {
  signInOperations,
  activateOperations,
  signOutOperations,
} from "@/lib/operations/accounts";
import {
  usernameInput,
  staffPassword,
  opsCookie,
  opsCookieOptions,
  publicActor,
} from "@/lib/operations/model";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const installed = await operationsAccessReady();
    const actor = installed ? await operationsIdentity(request) : null;
    const [owner] = installed
      ? await getSql()`SELECT EXISTS(SELECT 1 FROM gyvft_ops_users WHERE role='owner') AS present`
      : [{ present: false }];
    return customerReply({
      ok: true,
      installed,
      needsOwnerSetup: !owner.present,
      actor: actor?.kind === "user" ? publicActor(actor) : null,
    });
  } catch {
    return customerReply(
      { ok: false, message: "Operations sign-in is temporarily unavailable." },
      503,
    );
  }
}
const command = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("login"),
      username: usernameInput,
      password: z.string().min(1).max(128),
    })
    .strict(),
  z
    .object({
      op: z.literal("activate"),
      token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      password: staffPassword,
    })
    .strict(),
  z.object({ op: z.literal("logout") }).strict(),
]);
export async function POST(request: Request) {
  try {
    assertOperationsOrigin(request, true);
    assertPublicFormRateLimit({
      ip:
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown",
      formKey: "ops-sign-in",
      limit: 12,
      windowMs: 60000,
    });
    const body = command.parse(await customerJson(request, 4096));
    if (body.op === "logout") {
      await signOutOperations(request, await operationsIdentity(request));
      const r = NextResponse.json(
        { ok: true },
        { headers: { "Cache-Control": "no-store" } },
      );
      r.cookies.set(opsCookie, "", { ...opsCookieOptions, maxAge: 0 });
      return r;
    }
    const result =
      body.op === "login"
        ? await signInOperations(body.username, body.password)
        : await activateOperations(body.token, body.password);
    const r = NextResponse.json(
      { ok: true, actor: publicActor(result.actor) },
      { headers: { "Cache-Control": "no-store" } },
    );
    r.cookies.set(opsCookie, result.token, opsCookieOptions);
    return r;
  } catch (e) {
    return customerReply(
      {
        ok: false,
        message:
          e instanceof AppError
            ? e.message
            : e instanceof z.ZodError
              ? e.issues[0]?.message
              : "Sign-in could not be confirmed. Try again.",
      },
      e instanceof AppError ? e.status : e instanceof z.ZodError ? 400 : 503,
    );
  }
}

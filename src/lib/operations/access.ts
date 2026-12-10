import "server-only";
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { getSql } from "@/lib/database/client";
import { AppError } from "@/lib/errors/app-error";
import { customerReply } from "@/lib/customer/api";
import { assertPublicFormRateLimit } from "@/lib/security/memory-guards";
import { logger } from "@/lib/logging/logger";
import { operationsAccessReady, operationsIdentity } from "./session";
import { operationsPolicy, operationAuditData } from "./policy";
import type { OperationsActor } from "./model";
export function assertOperationsOrigin(request: Request, required = false) {
  const origin = request.headers.get("origin");
  if (
    (required && !origin) ||
    (origin && origin !== new URL(request.url).origin)
  )
    throw new AppError("FORBIDDEN", "Use GYVFT Operations from this site.");
}
export async function beginOperationsAudit(
  actor: OperationsActor,
  area: string,
  operation: string,
  body: Record<string, unknown>,
  tx: Sql = getSql(),
) {
  const id = randomUUID(),
    data = operationAuditData(body);
  await tx`INSERT INTO gyvft_ops_audit(id,user_id,actor_type,actor_username,actor_name,area,operation,targets,summary,outcome)
    VALUES(${id},${actor.id},${actor.kind},${actor.username},${actor.name},${area},${operation},${tx.json(data.targets)},${tx.json(data.summary)},'started')`;
  return id;
}
export async function finishOperationsAudit(
  id: string,
  outcome: "completed" | "rejected" | "unconfirmed",
  status: number,
  tx: Sql = getSql(),
  result: Record<string, unknown> = {},
) {
  const data = operationAuditData(result);
  await tx`UPDATE gyvft_ops_audit SET outcome=${outcome},http_status=${status},finished_at=now(),targets=targets||${tx.json(data.targets)},summary=summary||${tx.json(data.summary)} WHERE id=${id} AND outcome='started'`;
}
async function bodyData(
  request: Request,
  limit = 4 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const reader = request.clone().body?.getReader();
  if (!reader) throw new AppError("VALIDATION_ERROR", "Missing operation.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const r = await reader.read();
    if (r.done) break;
    size += r.value.byteLength;
    if (size > limit) {
      void reader.cancel();
      throw new AppError("VALIDATION_ERROR", "Request is too large.", {
        status: 413,
      });
    }
    chunks.push(r.value);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {}
  throw new AppError("VALIDATION_ERROR", "Invalid operation.");
}
export function operationsHandler(
  area: string,
  handler: (request: Request, actor: OperationsActor) => Promise<Response>,
) {
  return async function POST(request: Request) {
    let auditId: string | undefined;
    try {
      assertPublicFormRateLimit({
        ip:
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "unknown",
        formKey: "ops-access-" + area,
        limit: 240,
        windowMs: 60000,
      });
      const reportBody =
        area === "report" ? await bodyData(request, 4096) : null;
      const actor = await operationsIdentity(request, reportBody?.secret);
      if (!actor)
        return customerReply(
          { ok: false, message: "Sign in to Operations to continue." },
          401,
        );
      assertOperationsOrigin(request, actor.kind === "user");
      const body = reportBody || (await bodyData(request));
      const op =
        typeof body.op === "string" && /^[a-z_]{1,70}$/.test(body.op)
          ? body.op
          : area;
      const policy = operationsPolicy(area, op);
      const installed = await operationsAccessReady();
      if (installed && actor.kind === "recovery" && area !== "team") {
        if (policy.write) {
          const denied = await beginOperationsAudit(actor, area, op, body);
          await finishOperationsAudit(denied, "rejected", 403);
        }
        return customerReply(
          {
            ok: false,
            message:
              "Individual Operations access is enabled. Sign in with your username; use Team & activity for owner recovery.",
          },
          403,
        );
      }
      if (
        (policy.write || (policy.owner && actor.role !== "owner")) &&
        installed
      )
        auditId = await beginOperationsAudit(actor, area, op, body);
      if (policy.owner && actor.role !== "owner") {
        if (auditId) await finishOperationsAudit(auditId, "rejected", 403);
        return customerReply(
          {
            ok: false,
            message: "Only the Operations owner can perform this action.",
          },
          403,
        );
      }
      const response = await handler(request, actor);
      if (auditId) {
        const result = (await response
          .clone()
          .json()
          .catch(() => ({}))) as Record<string, unknown>;
        const outcome =
          response.status >= 500
            ? "unconfirmed"
            : response.ok && result.ok !== false
              ? "completed"
              : "rejected";
        try {
          await finishOperationsAudit(
            auditId,
            outcome,
            response.status,
            undefined,
            result.result && typeof result.result === "object"
              ? (result.result as Record<string, unknown>)
              : result,
          );
        } catch {
          logger.warn("Operations audit completion could not be confirmed", {
            requestId: auditId,
            code: "OPS_AUDIT_UNCONFIRMED",
          });
        }
        response.headers.set("X-Operations-Audit-Id", auditId);
      }
      return response;
    } catch (error) {
      const status = error instanceof AppError ? error.status : 503;
      if (auditId)
        try {
          await finishOperationsAudit(
            auditId,
            status >= 500 ? "unconfirmed" : "rejected",
            status,
          );
        } catch {}
      return customerReply(
        {
          ok: false,
          message:
            error instanceof AppError
              ? error.message
              : auditId
                ? "The action outcome could not be confirmed. Check Operations activity before retrying."
                : "Operations access could not be confirmed. No new action was started; refresh before retrying.",
          ...(auditId ? { auditId } : {}),
        },
        status,
      );
    }
  };
}

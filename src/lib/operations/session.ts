import "server-only";
import { AppError } from "@/lib/errors/app-error";
import { getSql } from "@/lib/database/client";
import { hashOpaqueToken, isOpaqueToken } from "@/lib/customer/password";
import { validSetupSecret } from "@/lib/security/setup-secret";
import { opsCookie, recoveryActor, type OperationsActor } from "./model";
export async function operationsAccessReady() {
  if (!process.env.DATABASE_URL) return false;
  const [r] =
    await getSql()`SELECT to_regclass('gyvft_ops_users') IS NOT NULL AND to_regclass('gyvft_ops_sessions') IS NOT NULL AND to_regclass('gyvft_ops_tokens') IS NOT NULL AND to_regclass('gyvft_ops_audit') IS NOT NULL AS ready, (to_regclass('gyvft_ops_users') IS NOT NULL OR to_regclass('gyvft_ops_sessions') IS NOT NULL OR to_regclass('gyvft_ops_tokens') IS NOT NULL OR to_regclass('gyvft_ops_audit') IS NOT NULL) AS partial`;
  if (r?.partial && !r.ready)
    throw new AppError(
      "SETUP_REQUIRED",
      "Operations access storage is incomplete. No new action was started; ask the owner to check team setup.",
    );
  return r?.ready === true;
}
export function operationsToken(request: Request) {
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(opsCookie + "="))
    ?.slice(opsCookie.length + 1);
  return token && isOpaqueToken(token) ? token : null;
}
export async function operationsIdentity(
  request: Request,
  legacySecret?: unknown,
): Promise<OperationsActor | null> {
  const token = operationsToken(request);
  if (token && (await operationsAccessReady())) {
    const [u] =
      await getSql()`SELECT u.id,u.username,u.name,u.role FROM gyvft_ops_sessions s JOIN gyvft_ops_users u ON u.id=s.user_id
      WHERE s.token_hash=${hashOpaqueToken(token)} AND s.expires_at>now() AND s.auth_version=u.auth_version AND u.is_active AND u.password_hash IS NOT NULL`;
    if (u)
      return {
        id: String(u.id),
        kind: "user",
        username: String(u.username),
        name: String(u.name),
        role: u.role as "owner" | "operator",
      };
  }
  return validSetupSecret(legacySecret ?? request.headers.get("x-setup-secret"))
    ? recoveryActor
    : null;
}
export async function operationsReadAccess(request: Request) {
  const actor = await operationsIdentity(request);
  return !!actor && (actor.kind === "user" || !(await operationsAccessReady()));
}

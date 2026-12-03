import "server-only";
import type { Sql } from "postgres";
import { getSql, withTransaction } from "@/lib/database/client";
import { runPendingMigrations } from "@/lib/database/migrations";
import {
  hashCustomerPassword,
  verifyCustomerPassword,
  newOpaqueToken,
  hashOpaqueToken,
  isOpaqueToken,
} from "@/lib/customer/password";
import { AppError } from "@/lib/errors/app-error";
import { anonymousActor, type OperationsActor } from "./model";
import { beginOperationsAudit, finishOperationsAudit } from "./access";
import { operationsAccessReady, operationsToken } from "./session";
const fail = (message: string) => new AppError("CONFLICT", message);
const origin = () =>
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.gyvft.com";
// Valid scrypt shape for constant-work credential rejection; no account uses this password hash.
const dummyHash = "scrypt$32768$8$1$" + "0".repeat(32) + "$" + "0".repeat(128);
async function controlLock(tx: Sql) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended('gyvft-ops-user-management',0))`;
}
function actorFor(u: Record<string, unknown>): OperationsActor {
  return {
    id: String(u.id),
    username: String(u.username),
    name: String(u.name),
    role: u.role as "owner" | "operator",
    kind: "user",
  };
}
async function sessionFor(tx: Sql, id: string, version: number) {
  const token = newOpaqueToken();
  await tx`DELETE FROM gyvft_ops_sessions WHERE user_id=${id} AND expires_at<=now()`;
  await tx`INSERT INTO gyvft_ops_sessions(token_hash,user_id,auth_version,expires_at) VALUES(${hashOpaqueToken(token)},${id},${version},now()+interval '12 hours')`;
  return token;
}
async function setupToken(tx: Sql, id: string, version: number) {
  const token = newOpaqueToken();
  await tx`DELETE FROM gyvft_ops_tokens WHERE user_id=${id}`;
  await tx`INSERT INTO gyvft_ops_tokens(token_hash,user_id,auth_version,expires_at) VALUES(${hashOpaqueToken(token)},${id},${version},now()+interval '7 days')`;
  return new URL("/operations/activate#token=" + token, origin()).href;
}
export async function bootstrapOperations(input: {
  username: string;
  name: string;
  password: string;
  staff: { username: string; name: string }[];
}) {
  if (
    new Set([input.username, ...input.staff.map((u) => u.username)]).size !==
    input.staff.length + 1
  )
    throw fail("Choose distinct usernames for you and your teammates.");
  const hash = await hashCustomerPassword(input.password);
  await runPendingMigrations(getSql(), undefined, "operations-access");
  return withTransaction(async (tx) => {
    await controlLock(tx);
    const [exists] =
      await tx`SELECT count(*)::int AS n FROM gyvft_ops_users WHERE role='owner'`;
    if (exists.n)
      throw fail(
        "Individual access is already enabled. Sign in with your owner username, or use owner recovery access.",
      );
    const [owner] =
      await tx`INSERT INTO gyvft_ops_users(username,name,role,password_hash,last_login_at) VALUES(${input.username},${input.name},'owner',${hash},now()) RETURNING *`;
    const actor = actorFor(owner),
      audit = await beginOperationsAudit(
        actor,
        "team",
        "bootstrap",
        { user_id: String(owner.id) },
        tx,
      );
    const prepared = [];
    for (const staff of input.staff) {
      const [u] =
        await tx`INSERT INTO gyvft_ops_users(username,name,role) VALUES(${staff.username},${staff.name},'operator') RETURNING id,username,name,auth_version`;
      const event = await beginOperationsAudit(
        actor,
        "team",
        "create_user",
        { user_id: String(u.id) },
        tx,
      );
      prepared.push({
        id: String(u.id),
        username: String(u.username),
        name: String(u.name),
        setupUrl: await setupToken(tx, String(u.id), Number(u.auth_version)),
      });
      await finishOperationsAudit(event, "completed", 201, tx);
    }
    await finishOperationsAudit(audit, "completed", 201, tx);
    return {
      actor,
      token: await sessionFor(tx, String(owner.id), Number(owner.auth_version)),
      prepared,
    };
  });
}
export async function signInOperations(username: string, password: string) {
  if (!(await operationsAccessReady())) {
    await verifyCustomerPassword(password, dummyHash);
    throw new AppError(
      "UNAUTHORIZED",
      "Username or password could not be verified.",
    );
  }
  const [found] =
    await getSql()`SELECT * FROM gyvft_ops_users WHERE username=${username}`;
  const valid = await verifyCustomerPassword(
    password,
    found?.password_hash || dummyHash,
  );
  const result = await withTransaction(async (tx) => {
    const [u] =
      await tx`SELECT * FROM gyvft_ops_users WHERE username=${username} FOR UPDATE`;
    const locked =
      u?.locked_until && new Date(u.locked_until).getTime() > Date.now();
    if (
      !valid ||
      !u ||
      !u.is_active ||
      locked ||
      u.password_hash !== found?.password_hash
    ) {
      if (u && !locked)
        await tx`UPDATE gyvft_ops_users SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts>=4 THEN now()+interval '15 minutes' ELSE NULL END WHERE id=${u.id}`;
      const event = await beginOperationsAudit(
        anonymousActor,
        "auth",
        "sign_in",
        u ? { user_id: String(u.id) } : {},
        tx,
      );
      await finishOperationsAudit(event, "rejected", 401, tx);
      return null;
    }
    const actor = actorFor(u),
      event = await beginOperationsAudit(
        actor,
        "auth",
        "sign_in",
        { user_id: String(u.id) },
        tx,
      );
    await tx`UPDATE gyvft_ops_users SET failed_attempts=0,locked_until=NULL,last_login_at=now() WHERE id=${u.id}`;
    const token = await sessionFor(tx, String(u.id), Number(u.auth_version));
    await finishOperationsAudit(event, "completed", 200, tx);
    return { actor, token };
  });
  if (!result)
    throw new AppError(
      "UNAUTHORIZED",
      "Username or password could not be verified. Wait 15 minutes after repeated attempts, or ask the owner to reset access.",
    );
  return result;
}
export async function activateOperations(token: string, password: string) {
  if (!isOpaqueToken(token) || !(await operationsAccessReady()))
    throw fail(
      "This setup link is invalid or expired. Ask the owner for a new link.",
    );
  const hash = await hashCustomerPassword(password);
  return withTransaction(async (tx) => {
    const [candidate] =
      await tx`SELECT user_id FROM gyvft_ops_tokens WHERE token_hash=${hashOpaqueToken(token)}`;
    if (!candidate)
      throw fail(
        "This setup link is invalid or expired. Ask the owner for a new link.",
      );
    const [u] =
      await tx`SELECT * FROM gyvft_ops_users WHERE id=${candidate.user_id} FOR UPDATE`;
    const [t] =
      await tx`SELECT * FROM gyvft_ops_tokens WHERE token_hash=${hashOpaqueToken(token)} AND used_at IS NULL AND expires_at>now() FOR UPDATE`;
    if (!u?.is_active || !t || t.auth_version !== u.auth_version)
      throw fail(
        "This setup link is invalid or expired. Ask the owner for a new link.",
      );
    const actor = actorFor(u),
      event = await beginOperationsAudit(
        actor,
        "auth",
        "password_setup",
        { user_id: String(u.id) },
        tx,
      );
    await tx`UPDATE gyvft_ops_users SET password_hash=${hash},auth_version=auth_version+1,failed_attempts=0,locked_until=NULL,last_login_at=now() WHERE id=${u.id}`;
    await tx`UPDATE gyvft_ops_tokens SET used_at=now() WHERE user_id=${u.id}`;
    await tx`DELETE FROM gyvft_ops_sessions WHERE user_id=${u.id}`;
    const session = await sessionFor(
      tx,
      String(u.id),
      Number(u.auth_version) + 1,
    );
    await finishOperationsAudit(event, "completed", 200, tx);
    return { actor, token: session };
  });
}
export async function signOutOperations(
  request: Request,
  actor: OperationsActor | null,
) {
  const token = operationsToken(request);
  if (!token || !(await operationsAccessReady())) return;
  await withTransaction(async (tx) => {
    const event = actor
      ? await beginOperationsAudit(actor, "auth", "sign_out", {}, tx)
      : null;
    await tx`DELETE FROM gyvft_ops_sessions WHERE token_hash=${hashOpaqueToken(token)}`;
    if (event) await finishOperationsAudit(event, "completed", 200, tx);
  });
}
export async function operationsTeam() {
  return getSql()`SELECT id,username,name,role,is_active,password_hash IS NULL AS setup_pending,last_login_at,created_at FROM gyvft_ops_users ORDER BY role DESC,lower(name),id`;
}
export async function createOperationsUser(input: {
  username: string;
  name: string;
}) {
  return withTransaction(async (tx) => {
    await controlLock(tx);
    const [exists] =
      await tx`SELECT id FROM gyvft_ops_users WHERE username=${input.username}`;
    if (exists)
      throw fail(
        "That username already exists. Use its setup/reset action instead of creating a duplicate.",
      );
    const [u] =
      await tx`INSERT INTO gyvft_ops_users(username,name,role) VALUES(${input.username},${input.name},'operator') RETURNING id,auth_version`;
    return {
      id: String(u.id),
      ...input,
      setupUrl: await setupToken(tx, String(u.id), Number(u.auth_version)),
    };
  });
}
export async function resetOperationsUser(id: string) {
  return withTransaction(async (tx) => {
    await controlLock(tx);
    const [u] =
      await tx`SELECT * FROM gyvft_ops_users WHERE id=${id} FOR UPDATE`;
    if (!u?.is_active) throw fail("Choose an active team account.");
    await tx`UPDATE gyvft_ops_users SET password_hash=NULL,auth_version=auth_version+1,failed_attempts=0,locked_until=NULL WHERE id=${id}`;
    await tx`DELETE FROM gyvft_ops_sessions WHERE user_id=${id}`;
    return {
      id,
      username: String(u.username),
      name: String(u.name),
      setupUrl: await setupToken(tx, id, Number(u.auth_version) + 1),
    };
  });
}
export async function setOperationsUserActive(id: string, active: boolean) {
  return withTransaction(async (tx) => {
    await controlLock(tx);
    const [u] =
      await tx`SELECT * FROM gyvft_ops_users WHERE id=${id} FOR UPDATE`;
    if (!u) throw fail("Team account not found.");
    if (!active && u.role === "owner") {
      const [others] =
        await tx`SELECT count(*)::int AS n FROM gyvft_ops_users WHERE role='owner' AND is_active AND id<>${id} AND password_hash IS NOT NULL`;
      if (!others.n) throw fail("Keep at least one active owner account.");
    }
    await tx`UPDATE gyvft_ops_users SET is_active=${active},auth_version=auth_version+1 WHERE id=${id}`;
    await tx`DELETE FROM gyvft_ops_sessions WHERE user_id=${id}`;
    await tx`DELETE FROM gyvft_ops_tokens WHERE user_id=${id}`;
    return { id, active };
  });
}
export async function operationsActivity(input: {
  userId: string | null;
  page: number;
  outcome: string | null;
}) {
  return getSql()`SELECT id,user_id,actor_type,actor_username,actor_name,area,operation,targets,summary,outcome,http_status,created_at,finished_at FROM gyvft_ops_audit
    WHERE (${input.userId}::uuid IS NULL OR user_id=${input.userId}::uuid) AND (${input.outcome}::text IS NULL OR outcome=${input.outcome})
    ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET ${input.page * 50}`;
}

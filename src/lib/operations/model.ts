import { z } from "zod";
export const usernameInput = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z][a-z0-9._-]{2,39}$/,
    "Use 3–40 lowercase letters, numbers, dots, dashes or underscores.",
  );
export const staffInput = z
  .object({ username: usernameInput, name: z.string().trim().min(1).max(100) })
  .strict();
export const staffPassword = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
export type OperationsActor = {
  id: string | null;
  kind: "user" | "recovery" | "anonymous";
  username: string;
  name: string;
  role: "owner" | "operator";
};
export const recoveryActor: OperationsActor = {
  id: null,
  kind: "recovery",
  username: "recovery",
  name: "Shared owner recovery access",
  role: "owner",
};
export const anonymousActor: OperationsActor = {
  id: null,
  kind: "anonymous",
  username: "unverified",
  name: "Unverified sign-in",
  role: "operator",
};
export const opsCookie = "gyvft_operations_session";
export const opsCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 12 * 60 * 60,
};
export const publicActor = (actor: OperationsActor) => ({
  id: actor.id,
  username: actor.username,
  name: actor.name,
  role: actor.role,
  kind: actor.kind,
});

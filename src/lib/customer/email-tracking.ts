import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  operationsValueKey,
  openOperationsValue,
} from "@/lib/security/operations-values";
import { getSql } from "@/lib/database/client";
const purpose = (kind: "open" | "click") => `gyvft:email-${kind}:v1`;
export function trackedEmailLinks(
  id: string,
  destination: string,
  origin: string,
) {
  try {
    z.string().uuid().parse(id);
    const url = new URL(destination, origin),
      base = new URL(origin);
    if (
      url.origin !== base.origin ||
      !["/account", "/account/rewards", "/account/login"].includes(url.pathname)
    )
      return null;
    const token = (kind: "open" | "click") =>
      `${kind === "open" ? "o" : "c"}.${id}.${createHmac(
        "sha256",
        operationsValueKey(purpose(kind)),
      )
        .update(id)
        .digest("base64url")}`;
    return {
      click: new URL("/api/email-tracking/" + token("click"), base).href,
      open: new URL("/api/email-tracking/" + token("open"), base).href,
    };
  } catch {
    return null;
  }
}
export function decodeEmailTrackingToken(
  token: string,
): { id: string; kind: "open" | "click" } | null {
  try {
    const [prefix, id, mac, ...extra] = token.split(".");
    if (
      extra.length ||
      !["o", "c"].includes(prefix) ||
      !z.string().uuid().safeParse(id).success ||
      !mac
    )
      return null;
    const kind = prefix === "o" ? "open" : "click";
    const expected = createHmac("sha256", operationsValueKey(purpose(kind)))
      .update(id)
      .digest();
    const actual = Buffer.from(mac, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(expected, actual))
      return null;
    return { id, kind };
  } catch {
    return null;
  }
}
export async function recordEmailSignal(id: string, kind: "open" | "click") {
  const sql = getSql();
  const [ready] =
    await sql`SELECT to_regclass('gyvft_customer_mail') IS NOT NULL AS ready`;
  if (!ready?.ready) return;
  if (kind === "open")
    await sql`UPDATE gyvft_customer_mail SET opened_at=COALESCE(opened_at,now()) WHERE id=${id}::uuid`;
  else
    await sql`UPDATE gyvft_customer_mail SET clicked_at=COALESCE(clicked_at,now()) WHERE id=${id}::uuid`;
}
export async function emailTrackingDestination(id: string) {
  const [mail] =
    await getSql()`SELECT m.kind,e.token_ciphertext FROM gyvft_customer_mail m LEFT JOIN gyvft_customer_setup_emails e ON e.id=m.id AND e.account_id=m.account_id WHERE m.id=${id}::uuid`;
  if (!mail) return null;
  if (mail.kind === "aarla-welcome") return "/account/rewards";
  if (mail.kind === "gyvft-welcome") return "/account";
  if (mail.kind !== "invitation" || !mail.token_ciphertext) return null;
  // The pixel signature cannot be used as the click signature. Only the latter resolves the existing setup link.
  const token = openOperationsValue(
    String(mail.token_ciphertext),
    "gyvft:customer-setup-email:v1",
  );
  const url = new URL("/account/login", "https://www.gyvft.com");
  url.searchParams.set("reset", token);
  url.searchParams.set("setup", "1");
  return url.pathname + url.search;
}

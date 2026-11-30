import {
  decodeEmailTrackingToken,
  recordEmailSignal,
  emailTrackingDestination,
} from "@/lib/customer/email-tracking";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const signal = decodeEmailTrackingToken((await params).token);
  if (!signal) return new Response(null, { status: 404, headers });
  try {
    await recordEmailSignal(signal.id, signal.kind);
  } catch {
    /* Tracking must never prevent account setup. */
  }
  if (signal.kind === "open")
    return new Response(
      Buffer.from(
        "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
        "base64",
      ),
      { headers: { ...headers, "Content-Type": "image/gif" } },
    );
  let target: string | null;
  try {
    target = await emailTrackingDestination(signal.id);
  } catch {
    return new Response(null, { status: 503, headers });
  }
  if (!target) return new Response(null, { status: 404, headers });
  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.NODE_ENV === "production"
      ? "https://www.gyvft.com"
      : "http://localhost:3000");
  return new Response(null, {
    status: 302,
    headers: { ...headers, Location: new URL(target, origin).href },
  });
}

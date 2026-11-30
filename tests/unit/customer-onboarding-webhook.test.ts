import { createHmac } from "node:crypto";
import { beforeEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/customer/mail-events", () => ({
  saveCustomerMailEvent: state.save,
}));
import { POST } from "@/app/api/webhooks/resend/route";
const key = Buffer.from("fictional-local-webhook-signing-key");
const secret = "whsec_" + key.toString("base64");
function request(
  body: string,
  valid = true,
  timestamp = String(Math.floor(Date.now() / 1000)),
) {
  const id = "msg_local_fixture";
  const signature = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
  return new Request("https://www.gyvft.com/api/webhooks/resend", {
    method: "POST",
    headers: {
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": valid ? "v1," + signature : "invalid",
    },
    body,
  });
}
beforeEach(() => {
  state.save.mockReset().mockResolvedValue(undefined);
  vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
});
it("accepts only signed raw payloads and never needs the sending credential", async () => {
  const body = JSON.stringify({
    type: "email.delivered",
    created_at: new Date().toISOString(),
    data: { email_id: "fixture", to: ["fixture@example.test"] },
  });
  expect((await POST(request(body))).status).toBe(200);
  expect(state.save).toHaveBeenCalledExactlyOnceWith(JSON.parse(body));
  expect((await POST(request(body, false))).status).toBe(400);
  expect(state.save).toHaveBeenCalledTimes(1);
});
it("rejects stale signatures and oversized bodies before persistence", async () => {
  expect((await POST(request("{}", true, "1614265330"))).status).toBe(400);
  expect((await POST(request("x".repeat(65537)))).status).toBe(413);
  expect(state.save).not.toHaveBeenCalled();
});
it("asks the provider to retry persistence failures and reports missing configuration honestly", async () => {
  state.save.mockRejectedValue(Error("fixture database unavailable"));
  expect((await POST(request("{}"))).status).toBe(503);
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
  expect((await POST(request("{}"))).status).toBe(503);
});

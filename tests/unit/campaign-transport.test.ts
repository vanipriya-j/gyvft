import { afterEach, it, expect, vi } from "vitest";
import { sendCampaignBatch } from "@/lib/campaigns/transport";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("uses the saved wire payload and one stable batch retry key", async () => {
  vi.stubEnv("RESEND_API_KEY", "local-fixture-key");
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ data: [{ id: "provider-fixture" }] }));
  vi.stubGlobal("fetch", fetch);
  const payload = [
    {
      from: "GYVFT <fixture@example.test>",
      to: ["customer@example.test"],
      subject: "Fictional bonus",
      text: "Fixture only",
    },
  ];
  expect(await sendCampaignBatch("fixture", payload)).toEqual([
    "provider-fixture",
  ]);
  expect(fetch.mock.calls[0][0]).toBe("https://api.resend.com/emails/batch");
  expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
    "gyvft-campaign-fixture",
  );
  expect(fetch.mock.calls[0][1].body).toBe(JSON.stringify(payload));
});
it("fails closed on uncertain responses or provider errors without exposing response details", async () => {
  vi.stubEnv("RESEND_API_KEY", "local-fixture-key");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(
      Response.json({ message: "private provider text" }, { status: 429 }),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(sendCampaignBatch("fixture", [{}])).rejects.toThrow(
    "CAMPAIGN_EMAIL_RESPONSE_UNCERTAIN",
  );
  await expect(sendCampaignBatch("fixture", [{}])).rejects.toThrow(
    "CAMPAIGN_EMAIL_HTTP_429",
  );
});

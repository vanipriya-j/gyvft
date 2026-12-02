import { expect, it } from "vitest";
import { setupEmailFailure } from "@/lib/customer/setup-email-failure";
it("shows actionable quota, permission and retry guidance without raw provider details", () => {
  const daily = setupEmailFailure({
    code: "EMAIL_HTTP_429",
    providerCode: "daily_quota_exceeded",
    message: "PRIVATE",
  });
  expect(daily.code).toBe("EMAIL_DAILY_QUOTA");
  expect(daily.message).toContain("daily sending allowance");
  expect(setupEmailFailure({ code: "EMAIL_HTTP_429" }).message).toContain(
    "Wait briefly",
  );
  expect(
    setupEmailFailure({
      code: "EMAIL_HTTP_403",
      providerCode: "invalid_api_key",
    }).code,
  ).toBe("EMAIL_CREDENTIAL_REJECTED");
  expect(
    setupEmailFailure({
      code: "EMAIL_HTTP_409",
      providerCode: "invalid_idempotent_request",
    }).code,
  ).toBe("EMAIL_RETRY_CONFLICT");
  expect(
    JSON.stringify(
      setupEmailFailure({
        code: "PRIVATE",
        providerCode: "PRIVATE",
        message: "PRIVATE",
      }),
    ),
  ).not.toContain("PRIVATE");
  expect(setupEmailFailure(new Error("private token"))).toMatchObject({
    code: "EMAIL_SETUP_UNCONFIRMED",
  });
});

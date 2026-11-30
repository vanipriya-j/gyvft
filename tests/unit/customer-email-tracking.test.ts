import { beforeEach, afterEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({ record: vi.fn(), destination: vi.fn() }));
vi.mock("@/lib/database/client", () => ({ getSql: vi.fn() }));
vi.mock("@/lib/customer/email-tracking", async (original) => ({
  ...(await original<typeof import("@/lib/customer/email-tracking")>()),
  recordEmailSignal: state.record,
  emailTrackingDestination: state.destination,
}));
import {
  trackedEmailLinks,
  decodeEmailTrackingToken,
} from "@/lib/customer/email-tracking";
import {
  sealOperationsValue,
  openOperationsValue,
} from "@/lib/security/operations-values";
import { GET } from "@/app/api/email-tracking/[token]/route";
const id = "098028b4-7457-44e2-a155-31bc2d4fc4d3";
beforeEach(() => {
  vi.stubEnv("SETUP_SECRET", "fictional-operations-secret-for-local-tests");
  state.record.mockReset().mockResolvedValue(undefined);
  state.destination.mockReset().mockResolvedValue("/account/rewards");
});
afterEach(() => vi.unstubAllEnvs());
it("separates pixel signatures from click signatures and produces stable retry links without embedding credentials", () => {
  const links = trackedEmailLinks(
    id,
    "/account/login?reset=private-test-token&setup=1",
    "https://www.gyvft.com",
  )!;
  expect(links).toEqual(
    trackedEmailLinks(
      id,
      "/account/login?reset=private-test-token&setup=1",
      "https://www.gyvft.com",
    ),
  );
  expect(JSON.stringify(links)).not.toContain("private-test-token");
  const click = new URL(links.click).pathname.split("/").at(-1)!;
  const pixel = new URL(links.open).pathname.split("/").at(-1)!;
  expect(decodeEmailTrackingToken(click)).toEqual({ id, kind: "click" });
  expect(decodeEmailTrackingToken(pixel)).toEqual({ id, kind: "open" });
  expect(decodeEmailTrackingToken(pixel.replace(/^o\./, "c."))).toBe(null);
  expect(
    decodeEmailTrackingToken(
      click.replace(id, "098028b4-7457-44e2-a155-31bc2d4fc4d4"),
    ),
  ).toBe(null);
});
it("refuses arbitrary destinations and fails closed after secret changes", () => {
  expect(
    trackedEmailLinks(id, "https://evil.example", "https://www.gyvft.com"),
  ).toBe(null);
  const token = new URL(
    trackedEmailLinks(id, "/account", "https://www.gyvft.com")!.click,
  ).pathname
    .split("/")
    .at(-1)!;
  vi.stubEnv("SETUP_SECRET", "different-fictional-operations-secret");
  expect(decodeEmailTrackingToken(token)).toBe(null);
  vi.stubEnv("SETUP_SECRET", "");
  expect(trackedEmailLinks(id, "/account", "https://www.gyvft.com")).toBe(null);
});
it("encrypts management credentials with a distinct authenticated purpose", () => {
  const value = sealOperationsValue("secret-test-key", "settings");
  expect(value).not.toContain("secret-test-key");
  expect(openOperationsValue(value, "settings")).toBe("secret-test-key");
  expect(() => openOperationsValue(value, "email-click")).toThrow();
});

it("returns a private pixel and keeps successful navigation working if recording fails", async () => {
  const links = trackedEmailLinks(
    id,
    "/account/rewards",
    "https://www.gyvft.com",
  )!;
  const pixel = new URL(links.open).pathname.split("/").at(-1)!;
  const image = await GET(new Request(links.open), {
    params: Promise.resolve({ token: pixel }),
  });
  expect(image.headers.get("content-type")).toBe("image/gif");
  expect(image.headers.get("cache-control")).toContain("no-store");
  expect(state.destination).not.toHaveBeenCalled();
  state.record.mockRejectedValue(Error("fixture recording failure"));
  const click = new URL(links.click).pathname.split("/").at(-1)!;
  const redirect = await GET(
    new Request(links.click + "?target=https://evil.example"),
    { params: Promise.resolve({ token: click }) },
  );
  expect(redirect.status).toBe(302);
  expect(new URL(redirect.headers.get("location")!).pathname).toBe(
    "/account/rewards",
  );
  const bad = await GET(new Request(links.click), {
    params: Promise.resolve({ token: "c.invalid.invalid" }),
  });
  expect(bad.status).toBe(404);
});

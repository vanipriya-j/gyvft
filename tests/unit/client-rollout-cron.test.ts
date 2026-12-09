import { beforeEach, afterEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  ready: vi.fn(),
  settings: vi.fn(),
  process: vi.fn(),
  delivery: vi.fn(),
  reconcile: vi.fn(),
}));
vi.mock("@/lib/rewards/client-rollout", () => ({
  clientRolloutReady: state.ready,
  processClientRollout: state.process,
}));
vi.mock("@/lib/rewards/store", () => ({ rewardSettings: state.settings }));
vi.mock("@/lib/rewards/delivery-scan", () => ({
  refreshDeliveryHolds: state.delivery,
}));
vi.mock("@/lib/rewards/service", () => ({
  reconcileDueRewards: state.reconcile,
}));
import { GET as deliveries } from "@/app/api/cron/reward-deliveries/route";
import { GET as imports } from "@/app/api/cron/client-import/route";
beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "fixture-only");
  state.ready.mockReset().mockResolvedValue(true);
  state.settings.mockReset().mockResolvedValue({ client_import_enabled: true });
  state.process.mockReset().mockResolvedValue({ processed: 1 });
  state.delivery.mockReset().mockResolvedValue({ checked: 1 });
  state.reconcile.mockReset().mockResolvedValue({ checked: 0 });
});
afterEach(() => vi.unstubAllEnvs());
const req = () =>
  new Request("https://www.gyvft.com/api/cron/fixture", {
    headers: { authorization: "Bearer fixture-only" },
  });
it("requires cron authentication and configured storage before either worker can mutate", async () => {
  for (const fn of [deliveries, imports]) {
    expect((await fn(new Request(req().url))).status).toBe(401);
    state.ready.mockResolvedValue(false);
    expect((await fn(req())).status).toBe(200);
  }
  expect(state.delivery).not.toHaveBeenCalled();
  expect(state.process).not.toHaveBeenCalled();
});
it("uses the delivery worker before releasing matured balances and resumes saved imports", async () => {
  expect((await deliveries(req())).status).toBe(200);
  expect(state.delivery).toHaveBeenCalledOnce();
  expect(state.reconcile).toHaveBeenCalledOnce();
  expect((await imports(req())).status).toBe(200);
  expect(state.process).toHaveBeenCalledOnce();
});
it("does not turn on or backfill rewards on deployment", async () => {
  state.settings.mockResolvedValue({ client_import_enabled: false });
  expect((await imports(req())).status).toBe(200);
  expect(state.process).not.toHaveBeenCalled();
});
it("does not proceed to balance release after an unconfirmed delivery fetch", async () => {
  state.delivery.mockRejectedValue(Error("fixture failure"));
  expect((await deliveries(req())).status).toBe(503);
  expect(state.reconcile).not.toHaveBeenCalled();
});

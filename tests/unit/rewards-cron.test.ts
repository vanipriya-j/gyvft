import { beforeEach, afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  ready: vi.fn(),
  settings: vi.fn(),
  sync: vi.fn(),
  reconcile: vi.fn(),
}));
vi.mock("@/lib/rewards/store", () => ({
  rewardsReady: state.ready,
  rewardSettings: state.settings,
}));
vi.mock("@/lib/rewards/sync", () => ({ syncRewardOrders: state.sync }));
vi.mock("@/lib/rewards/service", () => ({
  reconcileDueRewards: state.reconcile,
}));
import { GET } from "@/app/api/cron/rewards/route";
beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "fixture-cron-secret");
  state.ready.mockReset().mockResolvedValue(true);
  state.settings
    .mockReset()
    .mockResolvedValue({ enabled: false, collection_id: null });
  state.sync.mockReset().mockResolvedValue({ processed: 2 });
  state.reconcile.mockReset().mockResolvedValue({ checked: 0 });
});
afterEach(() => vi.unstubAllEnvs());
const req = () =>
  new Request("https://www.gyvft.com/api/cron/rewards", {
    headers: { authorization: "Bearer fixture-cron-secret" },
  });
it("does not start a historical order scan while the owner has kept rewards off", async () => {
  const response = await GET(req());
  expect(response.status).toBe(200);
  expect(state.sync).not.toHaveBeenCalled();
  expect(state.reconcile).toHaveBeenCalledTimes(1);
});
it("syncs an enabled programme without a collection", async () => {
  state.settings.mockResolvedValue({ enabled: true, collection_id: null });
  expect((await GET(req())).status).toBe(200);
  expect(state.sync).toHaveBeenCalledTimes(1);
});
it("never installs missing tables or accepts unauthenticated scheduled work", async () => {
  expect(
    (await GET(new Request("https://www.gyvft.com/api/cron/rewards"))).status,
  ).toBe(401);
  state.ready.mockResolvedValue(false);
  expect((await GET(req())).status).toBe(200);
  expect(state.sync).not.toHaveBeenCalled();
  expect(state.reconcile).not.toHaveBeenCalled();
});

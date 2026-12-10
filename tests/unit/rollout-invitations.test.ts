import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const state = vi.hoisted(() => ({ process: vi.fn() }));
vi.mock("@/lib/customer/rollout-invitations", () => ({
  processRolloutInvitations: state.process,
}));
import { GET } from "@/app/api/cron/customer-invitations/route";
import { GET as recovery } from "@/app/api/cron/customer-invitation-recovery/route";
import { migrationFiles } from "@/lib/database/migrations";
import {
  rolloutInvitationsFile,
  rolloutInvitationsChecksum,
} from "@/lib/database/rollout-invitations-activation";
import { operationsPolicy } from "@/lib/operations/policy";
beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "fixture-cron-only");
  state.process.mockReset().mockResolvedValue({ processed: 1, sent: 1 });
});
afterEach(() => vi.unstubAllEnvs());
it("pins private additive invitation setup outside the generic customer activation", async () => {
  expect(await migrationFiles("rollout-invitations")).toEqual([
    rolloutInvitationsFile,
  ]);
  expect(await migrationFiles("customer")).not.toContain(
    rolloutInvitationsFile,
  );
  const sql = readFileSync(
    "supabase/migrations/" + rolloutInvitationsFile,
    "utf8",
  );
  expect(createHash("sha256").update(sql).digest("hex")).toBe(
    rolloutInvitationsChecksum,
  );
  expect(sql).not.toMatch(
    /\b(?:DELETE\s+FROM|TRUNCATE|DROP\s+(?:TABLE|SCHEMA))\b/i,
  );
  expect(sql).toContain("invite_enabled boolean NOT NULL DEFAULT false");
});
it("allows staff preview/report access but owner-only enrollment, sends and pause", () => {
  for (const op of ["invitation_status", "invitation_preview"])
    expect(operationsPolicy("rewards", op)).toEqual({
      owner: false,
      write: false,
    });
  for (const op of [
    "invitation_enable",
    "invitation_process",
    "invitation_pause",
  ])
    expect(operationsPolicy("rewards", op)).toEqual({
      owner: true,
      write: true,
    });
});
it("authenticates both cron passes and never calls a sender without the hosting secret", async () => {
  for (const fn of [GET, recovery]) {
    expect(
      (
        await fn(
          new Request("https://www.gyvft.com/api/cron/customer-invitations"),
        )
      ).status,
    ).toBe(401);
    expect(state.process).not.toHaveBeenCalled();
  }
  for (const fn of [GET, recovery]) {
    expect(
      (
        await fn(
          new Request("https://www.gyvft.com/api/cron/customer-invitations", {
            headers: { authorization: "Bearer fixture-cron-only" },
          }),
        )
      ).status,
    ).toBe(200);
  }
  expect(state.process).toHaveBeenCalledTimes(2);
});
it("does not report an uncertain worker pass as successful", async () => {
  state.process.mockRejectedValue(Error("fixture failure"));
  const r = await GET(
    new Request("https://www.gyvft.com/api/cron/customer-invitations", {
      headers: { authorization: "Bearer fixture-cron-only" },
    }),
  );
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain("fixture failure");
});

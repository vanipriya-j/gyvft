import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, it, expect, vi } from "vitest";
import type { Sql } from "postgres";
const files = vi.hoisted(() => ({ read: vi.fn(), list: vi.fn() }));
vi.mock("fs/promises", () => ({ readFile: files.read, readdir: files.list }));
import {
  migrationFiles,
  runPendingMigrations,
} from "@/lib/database/migrations";
import {
  onboardingFile,
  onboardingPrerequisites,
} from "@/lib/database/onboarding-activation";
const source = readFileSync("supabase/migrations/" + onboardingFile, "utf8");
function connection(applied: readonly string[]) {
  const tx = Object.assign(
    vi.fn(async (parts: TemplateStringsArray) => {
      const q = parts.join("?");
      if (q.includes("pg_try_advisory")) return [{ acquired: true }];
      if (q.includes("information_schema")) return [{ uses_filename: false }];
      if (q.startsWith("SELECT id")) return applied.map((id) => ({ id }));
      return [];
    }),
    { unsafe: vi.fn() },
  );
  const begin = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx));
  return { sql: { begin } as unknown as Sql, tx, begin };
}
beforeEach(() => {
  vi.clearAllMocks();
  files.read.mockResolvedValue(source);
  files.list.mockResolvedValue(readdirSync("supabase/migrations"));
});
it("applies only the pinned onboarding SQL and skips it when already recorded", async () => {
  const first = connection(onboardingPrerequisites);
  expect(
    await runPendingMigrations(first.sql, undefined, "onboarding"),
  ).toEqual([onboardingFile]);
  expect(first.tx.unsafe).toHaveBeenCalledExactlyOnceWith(source);
  const replay = connection([...onboardingPrerequisites, onboardingFile]);
  expect(
    await runPendingMigrations(replay.sql, undefined, "onboarding"),
  ).toEqual([]);
  expect(replay.tx.unsafe).not.toHaveBeenCalled();
});
it("blocks changed SQL and missing prerequisites instead of applying other files", async () => {
  const missing = connection([]);
  await expect(
    runPendingMigrations(missing.sql, undefined, "onboarding"),
  ).rejects.toThrow("Earlier updates need separate review");
  expect(missing.tx.unsafe).not.toHaveBeenCalled();
  files.read.mockResolvedValue(source + "\n-- changed");
  const changed = connection(onboardingPrerequisites);
  await expect(
    runPendingMigrations(changed.sql, undefined, "onboarding"),
  ).rejects.toThrow("differs from the reviewed");
  expect(changed.begin).not.toHaveBeenCalled();
});

it("keeps onboarding outside generic customer setup", async () => {
  expect(await migrationFiles("customer")).not.toContain(onboardingFile);
});

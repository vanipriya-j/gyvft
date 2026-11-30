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
  emailReportsFile,
  emailReportsPrerequisites,
} from "@/lib/database/email-reports-activation";
const source = readFileSync("supabase/migrations/" + emailReportsFile, "utf8");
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
it("applies only the pinned email reporting SQL and skips it when already recorded", async () => {
  const first = connection(emailReportsPrerequisites);
  expect(
    await runPendingMigrations(first.sql, undefined, "email-reports"),
  ).toEqual([emailReportsFile]);
  expect(first.tx.unsafe).toHaveBeenCalledExactlyOnceWith(source);
  const replay = connection([...emailReportsPrerequisites, emailReportsFile]);
  expect(
    await runPendingMigrations(replay.sql, undefined, "email-reports"),
  ).toEqual([]);
  expect(replay.tx.unsafe).not.toHaveBeenCalled();
});
it("blocks changed SQL and missing prerequisites instead of applying other files", async () => {
  const missing = connection([]);
  await expect(
    runPendingMigrations(missing.sql, undefined, "email-reports"),
  ).rejects.toThrow("Earlier updates need separate review");
  expect(missing.tx.unsafe).not.toHaveBeenCalled();
  files.read.mockResolvedValue(source + "\n-- changed");
  const changed = connection(emailReportsPrerequisites);
  await expect(
    runPendingMigrations(changed.sql, undefined, "email-reports"),
  ).rejects.toThrow("differs from the reviewed");
  expect(changed.begin).not.toHaveBeenCalled();
});

it("keeps email reporting outside generic customer setup", async () => {
  expect(await migrationFiles("customer")).not.toContain(emailReportsFile);
});

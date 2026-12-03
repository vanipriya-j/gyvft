import { beforeEach, describe, expect, it, vi } from "vitest";
import { operationsAccessFile } from "@/lib/database/operations-access-activation";
import type { Sql } from "postgres";
const { files, read } = vi.hoisted(() => ({ files: vi.fn(), read: vi.fn() }));
vi.mock("fs/promises", () => ({ readdir: files, readFile: read }));
import {
  listMigrations,
  migrationFiles,
  MigrationBusyError,
  runPendingMigrations,
} from "@/lib/database/migrations";
function connection(
  options: {
    locked?: boolean;
    applied?: string[];
    failure?: boolean;
    filename?: boolean;
  } = {},
) {
  const tx = Object.assign(
    vi.fn(async (parts: TemplateStringsArray) => {
      const text = parts.join("?");
      if (text.includes("pg_try_advisory_xact_lock"))
        return [{ acquired: !options.locked }];
      if (text.includes("information_schema.columns"))
        return [{ uses_filename: options.filename === true }];
      if (text.startsWith("SELECT id") || text.startsWith("SELECT filename"))
        return (options.applied ?? []).map((id) => ({ id }));
      return [];
    }),
    {
      unsafe: vi.fn(async () => {
        if (options.failure) throw new Error("SQL failed");
      }),
    },
  );
  const sql = Object.assign(vi.fn(), {
    begin: vi.fn(async (fn: (transaction: unknown) => Promise<unknown>) =>
      fn(tx),
    ),
  });
  return { sql: sql as unknown as Sql, tx, begin: sql.begin };
}
describe("database migrations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    files.mockResolvedValue([
      "002_second.sql",
      "001_first.sql",
      "notes.txt",
      "../injected.sql",
    ]);
    read.mockImplementation(async (p: string) =>
      p.endsWith("001_first.sql") ? "FIRST SQL" : "SECOND SQL",
    );
  });
  it("keeps staff access in a dedicated pinned scope and rejects changed SQL before a transaction", async () => {
    expect(await migrationFiles("operations-access")).toEqual([
      operationsAccessFile,
    ]);
    const { sql, tx, begin } = connection();
    read.mockResolvedValue("ALTERED UNREVIEWED OPERATIONS SQL");
    await expect(
      runPendingMigrations(sql, undefined, "operations-access"),
    ).rejects.toThrow("differs from the reviewed version");
    expect(begin).not.toHaveBeenCalled();
    expect(tx.unsafe).not.toHaveBeenCalled();
  });
  it("accepts only packaged migration filenames and sorts them", async () => {
    expect(await migrationFiles()).toEqual(["001_first.sql", "002_second.sql"]);
  });
  it("does not create migration history when simply viewing status", async () => {
    const query = vi.fn().mockResolvedValueOnce([{ name: null }]);
    expect(await listMigrations(query as unknown as Sql)).toEqual([
      { id: "001_first.sql", appliedAt: null },
      { id: "002_second.sql", appliedAt: null },
    ]);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("skips applied migrations and records pending SQL within the transaction", async () => {
    const { sql, tx } = connection({ applied: ["001_first.sql"] });
    expect(await runPendingMigrations(sql)).toEqual(["002_second.sql"]);
    expect(tx.unsafe).toHaveBeenCalledExactlyOnceWith("SECOND SQL");
    const inserts = tx.mock.calls.filter(([p]) =>
      p.join("").startsWith("INSERT"),
    );
    expect(inserts).toHaveLength(1);
  });
  it("rejects overlapping runs before executing SQL or creating history", async () => {
    const { sql, tx } = connection({ locked: true });
    await expect(runPendingMigrations(sql)).rejects.toBeInstanceOf(
      MigrationBusyError,
    );
    expect(tx.unsafe).not.toHaveBeenCalled();
    expect(tx.mock.calls.some(([p]) => p.join("").startsWith("CREATE"))).toBe(
      false,
    );
  });
  it("propagates SQL failures out of the transaction without recording success", async () => {
    const { sql, tx } = connection({ failure: true });
    await expect(runPendingMigrations(sql)).rejects.toThrow("001_first.sql");
    expect(tx.mock.calls.some(([p]) => p.join("").startsWith("INSERT"))).toBe(
      false,
    );
  });
  it("reports the actual pending file then commit, without claiming completion before commit", async () => {
    const { sql } = connection({ applied: ["001_first.sql"] });
    const events: unknown[] = [];
    await runPendingMigrations(sql, (event) => events.push(event));
    expect(events).toEqual([
      { phase: "checking", total: 0, completed: 0 },
      { phase: "applying", total: 1, completed: 0, filename: "002_second.sql" },
      { phase: "committing", total: 1, completed: 1 },
    ]);
  });
  it("uses the existing filename tracker without altering its schema or history", async () => {
    const { sql, tx } = connection({
      filename: true,
      applied: ["001_first.sql"],
    });
    expect(await runPendingMigrations(sql)).toEqual(["002_second.sql"]);
    const statements = tx.mock.calls.map(([parts]) => parts.join("?"));
    expect(
      statements.some((text) => text.includes("SELECT filename AS id")),
    ).toBe(true);
    expect(
      statements.some((text) =>
        text.includes("INSERT INTO public.schema_migrations (filename)"),
      ),
    ).toBe(true);
    expect(
      statements.some(
        (text) => text.startsWith("ALTER") || text.startsWith("DELETE"),
      ),
    ).toBe(false);
    expect(tx.unsafe).toHaveBeenCalledExactlyOnceWith("SECOND SQL");
  });
  it("reads applied status from a filename-based tracker", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ name: "schema_migrations" }])
      .mockResolvedValueOnce([{ uses_filename: true }])
      .mockResolvedValueOnce([
        { id: "001_first.sql", applied_at: "2026-11-14T00:00:00Z" },
      ]);
    const status = await listMigrations(query as unknown as Sql);
    expect(status[0].appliedAt).toBe("2026-11-14T00:00:00.000Z");
    expect(status[1].appliedAt).toBeNull();
    expect(query.mock.calls[2][0].join("")).toContain("filename AS id");
  });
  it("prefers filename when the table also has an unrelated numeric id", async () => {
    const { sql, tx } = connection({ filename: true });
    await runPendingMigrations(sql);
    expect(
      tx.mock.calls.some(([parts]) =>
        parts.join("").startsWith("SELECT id FROM"),
      ),
    ).toBe(false);
  });
  it("public customer setup selects only the customer migrations, not legacy CRM SQL", async () => {
    files.mockResolvedValueOnce([
      "20260725000001_init.sql",
      "20260725000000_local_auth_stub.sql",
      "20261112000000_customer_portal.sql",
      "20261114000001_customer_accounts.sql",
      "20261114000002_customer_demo_requests.sql",
      "20261114000003_customer_observability.sql",
      "20261114000004_customer_gift_brief.sql",
      "20261114000005_customer_dashboard.sql",
      "20261115000001_b2c_pilot.sql",
      "20261116000001_gift_workspace.sql",
      "20261117000001_customer_home.sql",
      "20261119000001_gifting_journeys.sql",
      "20261119000002_circles.sql",
      "20261120000001_shipping.sql",
      "20261124000001_gift_option_images.sql",
      "20261124000002_agent_proposals.sql",
      "20261124000003_operations_intake.sql",
      "20261124000004_agent_operations.sql",
    ]);
    read
      .mockResolvedValueOnce("CUSTOMER ONLY SQL")
      .mockResolvedValueOnce("ACCOUNT SQL")
      .mockResolvedValueOnce("DEMO SQL")
      .mockResolvedValueOnce("OBSERVABILITY SQL")
      .mockResolvedValueOnce("GIFT BRIEF SQL")
      .mockResolvedValueOnce("DASHBOARD SQL")
      .mockResolvedValueOnce("PILOT SQL")
      .mockResolvedValueOnce("GIFT WORKSPACE SQL")
      .mockResolvedValueOnce("CUSTOMER HOME SQL")
      .mockResolvedValueOnce("GIFT JOURNEYS SQL")
      .mockResolvedValueOnce("CIRCLES SQL")
      .mockResolvedValueOnce("SHIPPING SQL")
      .mockResolvedValueOnce("OPTION IMAGES SQL")
      .mockResolvedValueOnce("AGENT PROPOSALS SQL")
      .mockResolvedValueOnce("OPERATIONS INTAKE SQL")
      .mockResolvedValueOnce("AGENT OPERATIONS SQL");
    const { sql, tx } = connection();
    expect(await runPendingMigrations(sql, undefined, "customer")).toEqual([
      "20261112000000_customer_portal.sql",
      "20261114000001_customer_accounts.sql",
      "20261114000002_customer_demo_requests.sql",
      "20261114000003_customer_observability.sql",
      "20261114000004_customer_gift_brief.sql",
      "20261114000005_customer_dashboard.sql",
      "20261115000001_b2c_pilot.sql",
      "20261116000001_gift_workspace.sql",
      "20261117000001_customer_home.sql",
      "20261119000001_gifting_journeys.sql",
      "20261119000002_circles.sql",
      "20261120000001_shipping.sql",
      "20261124000001_gift_option_images.sql",
      "20261124000002_agent_proposals.sql",
      "20261124000003_operations_intake.sql",
      "20261124000004_agent_operations.sql",
    ]);
    expect(tx.unsafe).toHaveBeenNthCalledWith(1, "CUSTOMER ONLY SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(2, "ACCOUNT SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(3, "DEMO SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(4, "OBSERVABILITY SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(5, "GIFT BRIEF SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(6, "DASHBOARD SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(7, "PILOT SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(8, "GIFT WORKSPACE SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(9, "CUSTOMER HOME SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(10, "GIFT JOURNEYS SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(11, "CIRCLES SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(12, "SHIPPING SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(13, "OPTION IMAGES SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(14, "AGENT PROPOSALS SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(15, "OPERATIONS INTAKE SQL");
    expect(tx.unsafe).toHaveBeenNthCalledWith(16, "AGENT OPERATIONS SQL");
    expect(read).toHaveBeenCalledTimes(16);
  });
  it("fails closed instead of falling back to legacy SQL if the customer migration is missing", async () => {
    await expect(migrationFiles("customer")).rejects.toThrow(
      "Packaged customer migration missing",
    );
  });
});

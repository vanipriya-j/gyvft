"use client";
import { useRef, useState } from "react";
import { LoaderCircle, Check } from "lucide-react";
import type { ZeroCandidate, ZeroReview } from "@/lib/rewards/zero-repair";

type Row = ZeroCandidate & {
  review?: ZeroReview;
  error?: string;
  saved?: boolean;
};
export function ZeroRewardRepair({
  post,
  onChanged,
}: {
  post: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [approved, setApproved] = useState(false),
    [message, setMessage] = useState("");
  const lock = useRef(false);
  const eligible = rows.filter((r) => r.review?.preview?.repair?.actionable);
  async function run(apply = false) {
    if (lock.current || (apply && (!ready || !approved))) return;
    lock.current = true;
    setBusy(true);
    let next = rows.map((r) => ({ ...r }));
    try {
      if (!apply) {
        setReady(false);
        setApproved(false);
        setRows([]);
        setMessage("Finding zero-balance accounts…");
        next = [];
        let after: string | null = null;
        const seen = new Set<string>(),
          cursors = new Set<string>();
        for (let page = 0; page < 200; page++) {
          const r = (await post({ op: "zero_customers", after })).result as {
            customers: ZeroCandidate[];
            after: string | null;
          };
          for (const customer of r.customers) {
            if (seen.has(customer.accountId))
              throw Error(
                "The customer list changed. Check again before applying.",
              );
            seen.add(customer.accountId);
            next.push(customer);
          }
          if (!r.after) break;
          if (cursors.has(r.after) || page === 199)
            throw Error(
              "The repair list could not finish. Nothing was applied.",
            );
          after = r.after;
          cursors.add(after);
        }
        setRows([...next]);
      }
      let failed = 0;
      for (let i = 0; i < next.length; i++) {
        const row = next[i],
          preview = row.review?.preview;
        if (apply && (row.saved || !preview?.repair?.actionable)) continue;
        setMessage(
          `${apply ? "Repairing" : "Checking"} ${i + 1} of ${next.length}: ${row.name || row.email}`,
        );
        row.error = undefined;
        try {
          if (apply) {
            await post({
              op: "zero_apply",
              accountId: row.accountId,
              customer: preview!.customer,
              id: preview!.id,
              fingerprint: preview!.fingerprint,
              confirm: true,
            });
            row.saved = true;
          } else
            row.review = (
              await post({ op: "zero_preview", accountId: row.accountId })
            ).result as ZeroReview;
        } catch (e) {
          row.error =
            e instanceof Error
              ? e.message
              : "This account could not be checked.";
          failed++;
        }
        next[i] = row;
        setRows([...next]);
      }
      if (!apply) setReady(true);
      setMessage(
        apply
          ? `Repair run complete: ${next.filter((r) => r.saved).length} accounts saved${failed ? `, ${failed} need retry or review` : ""}. Remaining zero balances are explained below.`
          : `${next.length} zero-balance accounts checked. ${next.filter((r) => r.review?.preview?.repair?.actionable).length} have eligible repairs. No changes saved.`,
      );
      if (apply) onChanged();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Repair could not finish.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="app-panel app-stack" aria-label="Zero-balance repair">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Zero balances</h2>
          <p className="text-sm text-muted-foreground">
            Check missing order rewards and repair eligible accounts together.
          </p>
        </div>
        <button
          className="app-button"
          disabled={busy}
          onClick={() => void run()}
        >
          Check zero balances
        </button>
      </div>
      <p
        role="status"
        aria-live="polite"
        className="flex items-center gap-2 text-sm"
      >
        {busy && <LoaderCircle size={16} className="animate-spin" />}
        {message}
      </p>
      {ready && eligible.some((r) => !r.saved) && (
        <div className="rounded-lg border border-border p-4">
          <p className="font-medium">
            {eligible.length} accounts ·{" "}
            {eligible.reduce(
              (n, r) => n + (r.review?.preview?.repair?.available || 0),
              0,
            )}{" "}
            available points after repair
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              disabled={busy}
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            Approve eligible order rewards for these accounts. Keep payment
            holds, exclusions and unresolved reviews.
          </label>
          <button
            className="app-button primary mt-3"
            disabled={busy || !approved}
            onClick={() => void run(true)}
          >
            Apply eligible repairs
          </button>
        </div>
      )}
      {!!rows.length && (
        <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
          {rows.map((row) => (
            <li key={row.accountId} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-medium">
                    {row.name || row.email}
                  </p>
                  <p className="break-all text-xs text-muted-foreground">
                    {row.email}
                  </p>
                </div>
                <p className="flex items-center gap-1 text-sm">
                  {row.saved && <Check size={14} />}{" "}
                  {row.saved ? "Saved · " : ""}
                  {row.review?.preview?.repair
                    ? `${row.review.preview.repair.available} available · ${row.review.preview.repair.pending} pending`
                    : row.review
                      ? "No matching purchases"
                      : row.error
                        ? "Blocked"
                        : "Checking…"}
                </p>
              </div>
              {row.error && (
                <p className="mt-2 text-sm text-red" role="alert">
                  {row.error}
                </p>
              )}
              {!!row.review?.reasons.length && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer">
                    {row.review.preview?.repair?.available
                      ? "Order checks"
                      : "Why zero / what remains"}
                  </summary>
                  <ul className="mt-2 list-disc pl-5">
                    {row.review.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

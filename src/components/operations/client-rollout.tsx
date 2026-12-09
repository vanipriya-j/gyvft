"use client";
import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Users } from "lucide-react";
import { reportCsv } from "@/lib/customer/conversion-model";
import { rolloutFlagLabels } from "@/lib/rewards/client-rollout-model";
type Post = (
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
type Status = {
  installed: boolean;
  enabled?: boolean;
  cronConfigured: boolean;
  scanAfter?: string | null;
  scanComplete?: boolean;
  retryAfterMs?: number;
  policy?: { businessHoldPaise: number };
  counts: null | {
    total: number;
    imported: number;
    held: number;
    errors: number;
    remaining: number;
    missing_email: number;
    missing_phone: number;
    available: number;
    pending: number;
  };
};
type Filter = "all" | "contacts" | "held" | "errors";
type Row = {
  customer_id: string;
  name: string;
  email: string;
  phone: string | null;
  flags: string[];
  state: string;
  last_error: string | null;
  result: null | {
    available: number;
    pending: number;
    orders: number;
    noPurchase: boolean;
    excluded?: number;
    heldOrders: { id: string; reason: string }[];
  };
};
type Page = { rows: Row[]; after: string | null };
export function ClientRollout({
  post,
  ownerAccess,
  onChanged,
  onInspect,
}: {
  post: Post;
  ownerAccess: boolean;
  onChanged: () => void;
  onInspect: (customerId: string) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [cutoff, setCutoff] = useState("25000"),
    [filter, setFilter] = useState<Filter>("contacts"),
    [page, setPage] = useState<Page>({ rows: [], after: null }),
    [reportBusy, setReportBusy] = useState(true);
  const running = useRef(false),
    stop = useRef(false),
    epoch = useRef(0);
  const result = <T,>(r: Record<string, unknown>) => r.result as T;
  useEffect(() => {
    const c = new AbortController();
    post({ op: "rollout_status" }, c.signal)
      .then((r) => {
        if (!c.signal.aborted) {
          const s = result<Status>(r);
          setStatus(s);
          if (s.policy) setCutoff(String(s.policy.businessHoldPaise / 100));
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      });
    return () => {
      c.abort();
      stop.current = true;
    };
  }, [post]);
  useEffect(() => {
    const c = new AbortController();
    const seq = ++epoch.current;
    post({ op: "rollout_report", filter }, c.signal)
      .then((r) => {
        if (!c.signal.aborted && seq === epoch.current)
          setPage(result<Page>(r));
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setReportBusy(false);
      });
    return () => c.abort();
  }, [post, filter, status?.counts?.imported, status?.counts?.total]);
  async function refresh() {
    const s = result<Status>(await post({ op: "rollout_status" }));
    setStatus(s);
    return s;
  }
  async function run() {
    if (running.current) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setMessage("");
    try {
      let s = result<Status>(
        await post({
          op: "rollout_begin",
          businessHoldPaise: Math.round(Number(cutoff) * 100),
          confirm: true,
        }),
      );
      setStatus(s);
      while (!s.scanComplete && !stop.current) {
        setMessage(
          "Reading Aarla contacts. Progress is saved after each page…",
        );
        await post({ op: "rollout_scan", after: s.scanAfter || null });
        s = await refresh();
      }
      while (s.counts?.remaining && !stop.current) {
        setMessage(
          "Importing clients and calculating points. You can pause after this batch…",
        );
        const previous = s.counts.remaining;
        s = result<Status>(await post({ op: "rollout_process" }));
        setStatus(s);
        if (s.retryAfterMs) {
          setMessage(
            "Waiting for Aarla's data connection to recover capacity. Your saved batch will resume automatically…",
          );
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(s.retryAfterMs!, 15000)),
          );
          s = await refresh();
          continue;
        }
        if (s.counts?.remaining === previous) {
          setMessage(
            "Another worker is handling these clients. Saved progress is safe; resume shortly.",
          );
          break;
        }
      }
      if (!s.counts?.remaining)
        setMessage(
          s.counts?.errors
            ? "Batch checked. Review the errors below and use Retry remaining; completed clients will not be duplicated."
            : "Import complete. Business holds and missing contacts are listed below. No invitations were sent.",
        );
      else if (stop.current)
        setMessage("Paused. Resume this saved batch whenever you’re ready.");
      onChanged();
    } catch (e) {
      setMessage(
        e instanceof Error
          ? `${e.message} Progress is saved. Resume to check the batch before retrying.`
          : "Import paused; saved progress is retained.",
      );
      await refresh().catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function exportRows() {
    setReportBusy(true);
    try {
      const rows: Row[] = [];
      let after: string | null = null;
      do {
        const p: Page = result<Page>(
          await post({ op: "rollout_report", filter, after }),
        );
        rows.push(...p.rows);
        if (p.after === after && p.after)
          throw Error("Report did not advance. Retry the export.");
        after = p.after;
      } while (after);
      const csv = reportCsv([
        [
          "Customer",
          "Email",
          "Phone",
          "Flags",
          "State",
          "Available points",
          "Pending points",
          "Orders",
          "Error",
        ],
        ...rows.map((r) => [
          r.name,
          r.email,
          r.phone,
          r.flags.map((f) => rolloutFlagLabels[f] || f).join("; "),
          r.state,
          r.result?.available ?? "",
          r.result?.pending ?? "",
          r.result?.orders ?? "",
          r.last_error || "",
        ]),
      ]);
      const url = URL.createObjectURL(
        new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `gyvft-clients-${filter}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Export could not complete.");
    } finally {
      setReportBusy(false);
    }
  }
  return (
    <section id="client-import" className="app-panel scroll-mt-24 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2">
            <Users size={20} />
            All Aarla clients
          </h2>
          <p className="mt-1 text-sm text-muted-text">
            Import contacts and calculate retail points in one batch.
          </p>
        </div>
        {status && (
          <span className="rounded bg-olive/20 px-2 py-1 text-xs">
            {status.scanComplete
              ? "Contact scan saved"
              : status.enabled
                ? "Batch in progress"
                : "Ready to start"}
          </span>
        )}
      </div>
      <p className="text-sm">
        ₹50 eligible spend = 1 point. Points become available 14 days after
        confirmed delivery. Missing delivery dates stay pending; business and
        large-spend accounts are held separately.
      </p>
      {ownerAccess && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">
            Hold purchase totals from ₹
            <input
              className="app-input max-w-40"
              type="number"
              min="100"
              max="1000000"
              value={cutoff}
              disabled={busy || !!status?.enabled}
              onChange={(e) => setCutoff(e.target.value)}
            />
          </label>
          <button
            className="app-button app-button-primary"
            disabled={
              busy ||
              !status ||
              !Number.isFinite(Number(cutoff)) ||
              Number(cutoff) < 100
            }
            onClick={() => void run()}
          >
            {busy ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Users size={16} />
            )}
            {busy
              ? "Importing…"
              : status?.enabled
                ? "Resume / retry remaining"
                : "Import all clients & points"}
          </button>
          {busy && (
            <button
              className="app-button"
              onClick={() => {
                stop.current = true;
                setMessage("Pausing after the current batch…");
              }}
            >
              Pause after batch
            </button>
          )}
        </div>
      )}
      {status?.counts && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Contacts", status.counts.total],
            ["Imported", status.counts.imported],
            ["Held separately", status.counts.held],
            [
              "Remaining / errors",
              `${status.counts.remaining} / ${status.counts.errors}`,
            ],
            ["Email missing", status.counts.missing_email],
            ["Phone missing", status.counts.missing_phone],
            ["Available at import", status.counts.available],
            ["Pending at import", status.counts.pending],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-olive/10 p-3">
              <p className="text-xs text-muted-text">{label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-text">
        Valid emails reuse an existing account or prepare one to claim. Clients
        without email remain flagged, with points held against their Aarla
        identity. Importing sends no messages.
      </p>
      {status && (
        <p className="text-xs text-muted-text">
          Daily checks: orders 09:15 IST · delivery holds 09:30 IST · unfinished
          imports 09:45 IST.
          {!status.cronConfigured && (
            <strong className="text-red-700">
              {" "}
              Scheduled jobs need the hosting cron secret configured; automatic
              runs are not ready.
            </strong>
          )}
        </p>
      )}
      <div role="status" aria-live="polite" className="text-sm">
        {message}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["contacts", "Missing contacts"],
            ["held", "Business / large holds"],
            ["errors", "Errors"],
            ["all", "All clients"],
          ] as [Filter, string][]
        ).map(([v, label]) => (
          <button
            className={`app-button ${filter === v ? "app-button-primary" : ""}`}
            aria-pressed={filter === v}
            disabled={busy || reportBusy || filter === v}
            key={v}
            onClick={() => {
              setReportBusy(true);
              setPage({ rows: [], after: null });
              setFilter(v);
            }}
          >
            {label}
          </button>
        ))}
        <button
          className="app-button ml-auto"
          disabled={reportBusy || busy || !status?.counts?.total}
          onClick={() => void exportRows()}
        >
          <Download size={15} />
          Export list
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-text">
              <th className="p-2">Customer</th>
              <th className="p-2">Contact</th>
              <th className="p-2">Status / points</th>
              <th className="p-2">Flags</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((r) => (
              <tr key={r.customer_id} className="border-b align-top">
                <td className="p-2 font-medium">
                  {r.result ? (
                    <button
                      className="text-left underline decoration-olive/40 underline-offset-4"
                      onClick={() => onInspect(r.customer_id)}
                    >
                      {r.name}
                    </button>
                  ) : (
                    r.name
                  )}
                </td>
                <td className="p-2">
                  <div>{r.email || "Email missing"}</div>
                  <div className="text-xs text-muted-text">
                    {r.phone || "Phone missing or unconfirmed"}
                  </div>
                </td>
                <td className="p-2">
                  {r.result ? (
                    <>
                      <span>
                        {r.result.available} available · {r.result.pending}{" "}
                        pending
                      </span>
                      {r.result.noPurchase && (
                        <div className="text-xs text-muted-text">
                          No purchases
                        </div>
                      )}
                      {!!r.result.excluded && (
                        <p className="text-xs text-muted-text">
                          {r.result.excluded} orders excluded · open customer
                          for reasons
                        </p>
                      )}
                      {!!r.result.heldOrders.length && (
                        <details>
                          <summary>
                            {r.result.heldOrders.length} order exceptions
                          </summary>
                          {r.result.heldOrders.map((o) => (
                            <p key={o.id} className="text-xs">
                              {o.id.split("/").at(-1)}: {o.reason}
                            </p>
                          ))}
                        </details>
                      )}
                    </>
                  ) : (
                    r.state
                  )}
                  {r.last_error && (
                    <p className="max-w-xs text-xs text-red-700">
                      {r.last_error}
                    </p>
                  )}
                </td>
                <td className="p-2 text-xs">
                  {r.flags.map((f) => (
                    <div key={f}>{rolloutFlagLabels[f] || f}</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!page.rows.length && (
        <p className="text-sm text-muted-text">
          {reportBusy
            ? "Loading…"
            : status?.counts?.total
              ? "No clients match this filter."
              : "Start the batch to load the client lists."}
        </p>
      )}
      {page.after && (
        <button
          className="app-button"
          disabled={reportBusy || busy}
          onClick={async () => {
            setReportBusy(true);
            try {
              const p: Page = result<Page>(
                await post({ op: "rollout_report", filter, after: page.after }),
              );
              setPage(p);
            } catch (e) {
              setMessage(
                e instanceof Error ? e.message : "List could not load.",
              );
            } finally {
              setReportBusy(false);
            }
          }}
        >
          Next 100
        </button>
      )}
    </section>
  );
}

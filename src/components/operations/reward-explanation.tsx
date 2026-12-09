"use client";
import { useEffect, useRef, useState } from "react";
import { OrderReview } from "./order-review";
import type {
  RewardExplanation as Explanation,
  RewardBalances,
  RewardSource,
  RewardSourcePage,
} from "@/lib/rewards/operations-model";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    paise / 100,
  );
const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not recorded";
export function RewardExplanation({
  explanation,
  balances,
  customerId,
  post,
  onChanged,
}: {
  explanation: Explanation;
  balances: RewardBalances;
  customerId: string | null;
  post: Post;
  onChanged: () => void;
}) {
  const [extra, setExtra] = useState<{
    seed: Explanation;
    entries: RewardSource[];
    next: RewardSourcePage["next"];
    busy: boolean;
    error: string;
  } | null>(null);
  const request = useRef<AbortController | null>(null),
    lock = useRef(false);
  useEffect(() => {
    const c = new AbortController();
    request.current = c;
    lock.current = false;
    return () => c.abort();
  }, [explanation]);
  const current = extra?.seed === explanation ? extra : null,
    entries = current?.entries ?? explanation.sources.entries,
    next = current ? current.next : explanation.sources.next;
  async function load() {
    const c = request.current;
    if (!customerId || !next || !c || c.signal.aborted || lock.current) return;
    lock.current = true;
    setExtra({ seed: explanation, entries, next, busy: true, error: "" });
    try {
      const r = await post(
        { op: "sources", customerId, before: next },
        c.signal,
      );
      if (!c.signal.aborted) {
        const page = r.result as RewardSourcePage;
        setExtra({
          seed: explanation,
          entries: [...entries, ...page.entries],
          next: page.next,
          busy: false,
          error: "",
        });
      }
    } catch (e) {
      if (!c.signal.aborted)
        setExtra({
          seed: explanation,
          entries,
          next,
          busy: false,
          error: e instanceof Error ? e.message : "Sources could not load.",
        });
    } finally {
      if (request.current === c) lock.current = false;
    }
  }
  return (
    <section
      className="ops-point-explanation"
      aria-label="How points were calculated"
    >
      <h3>Where these points came from</h3>
      <p className="text-sm text-muted-text mt-2">
        1 point per {money(explanation.paisePerPoint)} of eligible merchandise
        after discounts and tax, available {explanation.holdDays} days after
        successful payment. Fractions carry across orders.
      </p>
      <dl className="ops-point-equation">
        {[
          ["From orders", explanation.orderEarned],
          ["Manually added", explanation.manualAdded],
          ["Used", -balances.spent],
          ["Reserved", -balances.reserved],
          ["Expired", -balances.expired],
          ["Removed", -explanation.removed],
          ["Available", balances.available],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{(Number(value) || 0).toLocaleString("en-IN")}</dd>
          </div>
        ))}
      </dl>
      {!!balances.debt && (
        <p className="text-sm">Adjustment debt: {balances.debt} points.</p>
      )}
      {!!explanation.reasons.length && (
        <div className="ops-point-reasons">
          <h4>
            {balances.available
              ? "What affects this balance"
              : "Why are there no available points?"}
          </h4>
          <ul>
            {explanation.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted-text my-4">
        {explanation.orderCount} imported{" "}
        {explanation.orderCount === 1 ? "order" : "orders"} · Last Shopify order
        sync: {date(explanation.lastOrderSyncAt)}
        {!explanation.programmeEnabled ? " · New-order syncing is paused" : ""}.
        This shows saved records; it does not import missing history or change
        points.
      </p>
      {!entries.length ? (
        <p className="text-sm text-muted-text">
          No order or manual-credit sources recorded yet.
        </p>
      ) : (
        <div className="ops-point-sources">
          {entries.map((source) => (
            <div key={source.id}>
              <details className="ops-point-source">
                <summary>
                  <span className="ops-source-name">
                    {source.manual
                      ? "Manual credit"
                      : `Order ID ${source.id.split("/").at(-1)}`}
                    <small>{date(source.createdAt)}</small>
                  </span>
                  <span>
                    {source.manual
                      ? "—"
                      : source.eligiblePaise === null
                        ? "Awaiting review"
                        : money(source.eligiblePaise)}
                    <small>Eligible spend</small>
                  </span>
                  <span>
                    {source.pending ? `${source.pending} pending` : `${source.earned} pts`}<small>{source.status}</small>
                  </span>
                  <span className="ops-source-expand" aria-hidden="true">
                    +
                  </span>
                </summary>
                <div className="ops-source-detail">
                  <p className="font-medium">{source.reason}</p>
                  {source.manual ? (
                    <p className="mt-2">
                      Added by Operations, independently of purchase earnings.
                      Available from {date(source.availableAt)}.
                    </p>
                  ) : (
                    <p className="mt-2">
                      {source.eligiblePaise === null
                        ? "Eligible spend is awaiting review. This is not the order’s sale total."
                        : `Eligible spend: ${money(source.eligiblePaise)}.`}
                    </p>
                  )}
                  {!source.manual && source.status === "Credited" && (
                    <p className="mt-2">
                      ({money(source.eligiblePaise ?? 0)} eligible +{" "}
                      {money(source.carryInPaise)} carried forward) ÷{" "}
                      {money(explanation.paisePerPoint)} = {source.expected}{" "}
                      whole points; {money(source.carryOutPaise)} carries
                      forward.
                    </p>
                  )}
                  {source.status === "Awaiting delivery confirmation" && <p className="mt-2">Eligible points are recorded as pending. They become available 14 days after confirmed delivery; a fulfillment date alone does not release them.</p>}
                  {source.status === "14-day hold" && (
                    <p className="mt-2">
                      Available after {date(source.availableAt)}, provided the
                      order remains eligible.
                    </p>
                  )}
                  {source.status === "Awaiting approval" && (
                    <p className="mt-2">
                      This order has not been approved for allocation. It
                      contributes no new points yet.
                    </p>
                  )}
                  {source.status === "Recalculation due" && (
                    <p className="mt-2">
                      Current eligible calculation: {source.expected} points.
                      Recorded: {source.earned}. Operations reconciliation needs
                      review.
                    </p>
                  )}
                  <p className="mt-2 text-muted-text">
                    {source.used} used · {source.reserved} reserved ·{" "}
                    {source.expired} expired · {source.removed} removed
                  </p>
                  {source.expiresAt && (
                    <p className="mt-1 text-muted-text">
                      Expiry: {date(source.expiresAt)}
                    </p>
                  )}
                  {!source.manual && (
                    <a
                      className="inline-flex py-2 underline"
                      href={`https://admin.shopify.com/store/aarla-merch/orders/${source.id.split("/").at(-1)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open Shopify order
                    </a>
                  )}
                </div>
              </details>
              {!source.manual && customerId && (
                <OrderReview
                  customerId={customerId}
                  orderId={source.id}
                  post={post}
                  onChanged={onChanged}
                  visible={!!source.canReview}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {next && (
        <button
          className="app-button mt-4"
          disabled={!!current?.busy}
          onClick={() => void load()}
        >
          {current?.busy ? "Loading…" : "Load more sources"}
        </button>
      )}
      {current?.error && (
        <p role="alert" className="mt-3 text-sm">
          {current.error}
        </p>
      )}
    </section>
  );
}

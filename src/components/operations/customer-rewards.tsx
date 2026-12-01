"use client";
import { PointAdjustment } from "./point-adjustment";
import { RewardExplanation } from "./reward-explanation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, LoaderCircle, Search } from "lucide-react";
import type {
  RewardTarget,
  RewardCustomerPage,
  RewardCustomerDetail,
  RewardActivityPage,
  RewardCouponPage,
} from "@/lib/rewards/operations-model";
type Post = (
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const when = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not calculated yet";
const orderUrl = (id: string | null) =>
  id && /^gid:\/\/shopify\/Order\/\d+$/.test(id)
    ? `https://admin.shopify.com/store/aarla-merch/orders/${id.split("/").at(-1)}`
    : null;
const events: Record<string, string> = {
  earn: "Points earned",
  refund: "Order adjustment",
  expiry: "Points expired",
  "expiry-adjustment": "Expiry adjustment",
  reserve: "Points reserved",
  redeem: "Points used",
  release: "Reservation released",
  review: "Order reviewed",
  "manual-add": "Points added",
  "manual-remove": "Points removed",
  "manual-removal-release": "Removal adjusted after an earning change",
  "order-review-apply": "Order rewards reviewed",
  "pilot-import": "Opening rewards imported",
};
const states: Record<string, string> = {
  creating: "Creating",
  active: "Active",
  uncertain: "Confirmation pending",
  redeemed: "Used",
  released: "Released",
  expired: "Expired",
};
export function CustomerRewards({
  post,
  initialSearch = "",
  revision = 0,
  initialTarget = null,
  embedded = false,
  onChanged,
}: {
  post: Post;
  initialSearch?: string;
  revision?: number;
  initialTarget?: RewardTarget | null;
  embedded?: boolean;
  onChanged?: () => void;
}) {
  const [input, setInput] = useState(initialSearch),
    [query, setQuery] = useState(initialSearch),
    [page, setPage] = useState(0),
    [searchRevision, setSearchRevision] = useState(0),
    [list, setList] = useState<RewardCustomerPage | null>(null),
    [target, setTarget] = useState<RewardTarget | null>(initialTarget),
    [detail, setDetail] = useState<RewardCustomerDetail | null>(null),
    [busy, setBusy] = useState(false),
    [moreBusy, setMoreBusy] = useState(""),
    [message, setMessage] = useState("");
  const detailAbort = useRef<AbortController | null>(null),
    moreLock = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (target) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setList(null);
      setBusy(true);
      setMessage("");
      post({ op: "customers", query, page }, controller.signal)
        .then((r) => {
          if (!controller.signal.aborted)
            setList(r.result as RewardCustomerPage);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setMessage(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    });
    return () => controller.abort();
  }, [post, query, page, target, revision, searchRevision]);
  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    detailAbort.current = controller;
    moreLock.current = false;
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setDetail(null);
      setBusy(true);
      setMoreBusy("");
      setMessage("");
      post({ op: "customer", target }, controller.signal)
        .then((r) => {
          if (!controller.signal.aborted)
            setDetail(r.result as RewardCustomerDetail);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setMessage(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    });
    return () => controller.abort();
  }, [post, target, revision]);
  const detailKey = detail?.customer.key;
  useEffect(() => {
    if (detailKey) heading.current?.focus();
  }, [detailKey]);
  async function more(kind: "activity" | "coupons") {
    const controller = detailAbort.current;
    if (
      !detail?.customer.walletId ||
      !controller ||
      controller.signal.aborted ||
      moreLock.current
    )
      return;
    moreLock.current = true;
    setMoreBusy(kind);
    setMessage("");
    try {
      const result = await post(
        {
          op: kind,
          customerId: detail.customer.walletId,
          before: detail[kind].next,
        },
        controller.signal,
      );
      if (controller.signal.aborted || detailAbort.current !== controller)
        return;
      if (kind === "activity") {
        const value = result.result as RewardActivityPage;
        setDetail((d) =>
          d
            ? {
                ...d,
                activity: {
                  entries: [...d.activity.entries, ...value.entries],
                  next: value.next,
                },
              }
            : d,
        );
      } else {
        const value = result.result as RewardCouponPage;
        setDetail((d) =>
          d
            ? {
                ...d,
                coupons: {
                  entries: [...d.coupons.entries, ...value.entries],
                  next: value.next,
                },
              }
            : d,
        );
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setMessage(e instanceof Error ? e.message : "Could not load history.");
    } finally {
      if (detailAbort.current === controller) {
        moreLock.current = false;
        setMoreBusy("");
      }
    }
  }
  return (
    <section
      className="app-panel min-w-0"
      aria-labelledby="customer-rewards-title"
    >
      <h2 id="customer-rewards-title">Rewards</h2>
      {!embedded && (
        <>
          <p className="app-muted">
            Find an account, inspect its recorded balance and follow the full
            rewards history.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setTarget(null);
              setDetail(null);
              setQuery(input.trim());
              setPage(0);
              setSearchRevision((v) => v + 1);
            }}
            className="mt-5 flex flex-col gap-3 sm:flex-row"
          >
            <label className="min-w-0 flex-1 text-sm">
              Search customers
              <input
                className="app-input mt-2 w-full"
                value={input}
                maxLength={120}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Name or email"
              />
            </label>
            <button
              className="app-button primary self-start sm:self-end"
              type="submit"
            >
              <Search size={16} aria-hidden="true" />
              Search customers
            </button>
          </form>
        </>
      )}
      <div
        className="my-4 flex min-h-8 items-center gap-2 text-sm"
        role="status"
        aria-live="polite"
      >
        {(busy || moreBusy) && (
          <LoaderCircle
            size={16}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
        )}
        {busy
          ? "Loading customer rewards…"
          : moreBusy
            ? "Loading more history…"
            : message}
      </div>
      {target && !(embedded && initialTarget) && (
        <button
          type="button"
          className="app-button mb-5"
          onClick={() => {
            setTarget(null);
            setDetail(null);
            setMessage("");
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to customers
        </button>
      )}
      <div aria-busy={busy} className="min-h-48 min-w-0">
        {!target && !busy && list && (
          <>
            {!list.customers.length && (
              <p className="app-muted">No customers match this search.</p>
            )}
            <div className="divide-y divide-border">
              {list.customers.map((customer) => (
                <article
                  key={customer.key}
                  className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <h3 className="break-words">
                      {customer.name || customer.email}
                    </h3>
                    <p className="break-all text-sm text-muted-text">
                      {customer.email}
                    </p>
                    <p className="mt-1 text-xs text-muted-text">
                      {!customer.accountId
                        ? "GYVFT account not created"
                        : customer.isActive
                          ? "GYVFT account active"
                          : "Account inactive"}{" "}
                      ·{" "}
                      {!customer.walletId
                        ? "No rewards wallet yet"
                        : customer.verified
                          ? "Email verified"
                          : "Email verification pending"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <p className="text-sm">
                      <strong>
                        {customer.balances.available.toLocaleString("en-IN")}
                      </strong>{" "}
                      recorded available
                      {customer.balances.updateDue && (
                        <span className="block text-xs text-muted-text">
                          Recalculation due
                        </span>
                      )}
                    </p>
                    <button
                      type="button"
                      className="app-button"
                      onClick={() => setTarget(customer.target)}
                      aria-label={`View rewards for ${customer.email}`}
                    >
                      View rewards
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-text">
                {list.customers.length
                  ? `${page * 25 + 1}–${page * 25 + list.customers.length}`
                  : "0"}{" "}
                customers shown
              </p>
              <div className="app-actions">
                <button
                  type="button"
                  className="app-button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous customers
                </button>
                <button
                  type="button"
                  className="app-button"
                  disabled={!list.hasMore}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next customers
                </button>
              </div>
            </div>
          </>
        )}
        {target && detail && (
          <>
            {!embedded && (
              <h3
                ref={heading}
                tabIndex={-1}
                className="font-serif text-2xl outline-none"
              >
                {detail.customer.name || detail.customer.email}
              </h3>
            )}
            <p className="mt-1 break-all text-sm text-muted-text">
              {detail.customer.email}
            </p>
            <p className="mt-3 text-sm">
              {!detail.customer.walletId
                ? "This account has no rewards wallet yet."
                : detail.customer.verified
                  ? "Wallet email verified."
                  : "Wallet email verification is pending. Viewing this account does not verify or connect it."}
            </p>
            {detail.customer.accountEmail &&
              detail.customer.accountEmail !== detail.customer.email && (
                <p className="mt-2 text-sm">
                  Account email: {detail.customer.accountEmail}. Wallet identity
                  needs review.
                </p>
              )}
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Available", detail.customer.balances.available],
                ["Pending", detail.customer.balances.pending],
                ["Reserved", detail.customer.balances.reserved],
                ["Used", detail.customer.balances.spent],
                ["Earned & added", detail.customer.balances.earned],
                ["Expired", detail.customer.balances.expired],
                ["Debt", detail.customer.balances.debt],
              ].map(([label, value]) => (
                <div
                  className="rounded-lg border border-border p-4"
                  key={label}
                >
                  <p className="text-xs text-muted-text">{label}</p>
                  <p className="mt-1 font-serif text-2xl">
                    {Number(value).toLocaleString("en-IN")}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-text">
              Last calculated: {when(detail.customer.balances.lastCalculatedAt)}
              {detail.customer.balances.lastCalculatedAt ? " IST" : ""}. This
              view reads saved records; it does not change points.
            </p>
            {detail.customer.balances.updateDue && (
              <p className="mt-3 rounded-lg bg-olive-light p-3 text-sm">
                Recalculation is due. Use “Check reserved coupons” in Rewards to
                update recorded balances and expired points.
              </p>
            )}
            {!!detail.awaitingApproval && (
              <p className="mt-3 text-sm">
                {detail.awaitingApproval} orders are awaiting reward allocation
                or review.
              </p>
            )}
            {detail.explanation && (
              <RewardExplanation
                explanation={detail.explanation}
                balances={detail.customer.balances}
                customerId={detail.customer.walletId}
                post={post}
                onChanged={() => {
                  const controller = detailAbort.current;
                  void post({ op: "customer", target }, controller?.signal)
                    .then((r) => {
                      if (
                        controller &&
                        !controller.signal.aborted &&
                        controller === detailAbort.current
                      )
                        setDetail(r.result as RewardCustomerDetail);
                    })
                    .catch((e) => setMessage(e.message));
                  onChanged?.();
                }}
              />
            )}
            {detail.customer.walletId && (
              <PointAdjustment
                customerId={detail.customer.walletId}
                post={post}
                onChanged={() => {
                  const controller = detailAbort.current;
                  void post({ op: "customer", target }, controller?.signal)
                    .then((r) => {
                      if (
                        controller &&
                        !controller.signal.aborted &&
                        controller === detailAbort.current
                      )
                        setDetail(r.result as RewardCustomerDetail);
                    })
                    .catch((e) => setMessage(e.message));
                  onChanged?.();
                }}
              />
            )}
            <h3 className="mt-8 font-serif text-xl">Activity</h3>
            {!detail.activity.entries.length ? (
              <p className="mt-3 app-muted">No rewards activity recorded.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {detail.activity.entries.map((entry) => {
                  const link = orderUrl(entry.orderId || entry.reference);
                  return (
                    <li
                      key={entry.id}
                      className="flex justify-between gap-4 py-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {events[entry.kind] || entry.kind}
                        </p>
                        <p className="break-words text-sm text-muted-text">
                          {entry.detail}
                        </p>
                        <time className="mt-1 block text-xs text-muted-text">
                          {when(entry.createdAt)} IST
                        </time>
                        {entry.couponCode && (
                          <p className="mt-1 break-all font-mono text-xs">
                            {entry.couponCode}
                          </p>
                        )}
                        {link && (
                          <a
                            href={link}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex min-h-11 items-center text-sm underline"
                          >
                            Open Shopify order ↗
                          </a>
                        )}
                      </div>
                      <span className="shrink-0 text-sm font-medium">
                        {entry.points
                          ? `${entry.points > 0 ? "+" : ""}${entry.points} pts`
                          : "—"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {detail.activity.next && (
              <button
                type="button"
                className="app-button mt-4"
                disabled={!!moreBusy}
                onClick={() => void more("activity")}
              >
                Load more activity
              </button>
            )}
            <h3 className="mt-8 font-serif text-xl">
              Coupons & redemption history
            </h3>
            <p className="mt-2 text-sm text-muted-text">
              “Used” means Shopify usage was confirmed. Active or uncertain
              coupons may still hold reserved points.
            </p>
            {!detail.coupons.entries.length ? (
              <p className="mt-3 app-muted">
                No coupons or redemptions recorded.
              </p>
            ) : (
              <div className="mt-4 w-full overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      {["Coupon", "Benefit", "Status", "Issued / expires"].map(
                        (h) => (
                          <th
                            scope="col"
                            key={h}
                            className="border-b border-border p-3"
                          >
                            {h}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.coupons.entries.map((coupon) => {
                      const link = orderUrl(coupon.orderId);
                      return (
                        <tr key={coupon.id}>
                          <td className="max-w-56 border-b border-border p-3">
                            <span className="break-all font-mono text-xs">
                              {coupon.code}
                            </span>
                            {link && (
                              <a
                                href={link}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-2 inline-flex min-h-11 items-center underline"
                              >
                                Open order ↗
                              </a>
                            )}
                          </td>
                          <td className="border-b border-border p-3">
                            {coupon.kind === "points"
                              ? `${coupon.points} points`
                              : `₹${coupon.points} ${coupon.kind} offer`}
                            <span className="block text-xs text-muted-text">
                              Minimum ₹
                              {(coupon.minimumPaise / 100).toLocaleString(
                                "en-IN",
                              )}
                            </span>
                          </td>
                          <td className="border-b border-border p-3">
                            <span className="app-badge">
                              {states[coupon.state] || coupon.state}
                            </span>
                            <span className="mt-1 block text-xs text-muted-text">
                              {coupon.checkedAt
                                ? `Checked ${when(coupon.checkedAt)} IST`
                                : "Not checked yet"}
                            </span>
                          </td>
                          <td className="border-b border-border p-3">
                            {when(coupon.createdAt)}
                            <span className="mt-1 block text-xs text-muted-text">
                              Expires {when(coupon.expiresAt)} IST
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {detail.coupons.next && (
              <button
                type="button"
                className="app-button mt-4"
                disabled={!!moreBusy}
                onClick={() => void more("coupons")}
              >
                Load more coupons
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

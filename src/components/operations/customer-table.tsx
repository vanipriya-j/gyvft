"use client";
import { useEffect, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { CustomerWhatsApp } from "./customer-whatsapp";
import {
  CustomerSetupEmail,
  OperationsCustomerIntake,
  type IntakePost,
} from "./customer-intake";
import type {
  OperationsCustomerPage,
  OperationsCustomerRow,
  PurchaseTotal,
} from "@/lib/customer/operations-customer-model";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const money = (amount: number, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(
    amount / 100,
  );
export function OperationsCustomerTable({
  post,
  intakePost,
  revision,
  onGifts,
  onOpen,
  onRewards,
  onRequest,
}: {
  post: Post;
  intakePost: IntakePost;
  revision: number;
  onGifts: (email: string) => void;
  onOpen: (email: string) => void;
  onRewards: (customer: OperationsCustomerRow) => void;
  onRequest: (id: string) => Promise<void>;
}) {
  const [input, setInput] = useState(""),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [localRevision, setLocalRevision] = useState(0),
    [data, setData] = useState<OperationsCustomerPage | null>(null),
    [purchases, setPurchases] = useState<Record<string, PurchaseTotal> | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [purchaseBusy, setPurchaseBusy] = useState(false),
    [message, setMessage] = useState(""),
    [purchaseError, setPurchaseError] = useState(""),
    [purchaseRetry, setPurchaseRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setBusy(true);
      setData(null);
      setPurchases(null);
      setPurchaseBusy(false);
      setPurchaseError("");
      setMessage("");
      post({ op: "customer_accounts", query, page }, controller.signal)
        .then((r) => {
          if (!controller.signal.aborted)
            setData(r as unknown as OperationsCustomerPage);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setMessage(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    });
    return () => controller.abort();
  }, [post, query, page, revision, localRevision]);
  useEffect(() => {
    if (!data?.customers.length) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setPurchaseBusy(true);
      setPurchases(null);
      setPurchaseError("");
      post(
        {
          op: "customer_purchases",
          accountIds: data.customers.map((c) => c.id),
        },
        controller.signal,
      )
        .then((r) => {
          if (!controller.signal.aborted)
            setPurchases(r.purchases as Record<string, PurchaseTotal>);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setPurchaseError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setPurchaseBusy(false);
        });
    });
    return () => controller.abort();
  }, [post, data, purchaseRetry]);
  return (
    <section className="app-panel min-w-0" aria-label="Customer accounts">
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(input.trim());
          setPage(0);
          setLocalRevision((v) => v + 1);
        }}
      >
        <label className="min-w-0 flex-1 text-sm">
          Find a customer
          <input
            className="app-input mt-2 w-full"
            placeholder="Name or email"
            maxLength={120}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <button className="app-button primary self-start sm:self-end">
          <Search size={16} aria-hidden="true" />
          Search
        </button>
      </form>
      <div
        role="status"
        aria-live="polite"
        className="my-4 flex min-h-8 items-center gap-2 text-sm"
      >
        {(busy || purchaseBusy) && (
          <LoaderCircle
            size={16}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
        )}
        {busy
          ? "Loading customers…"
          : message ||
            (purchaseBusy ? "Checking Aarla purchase totals…" : purchaseError)}
      </div>
      {purchaseError && (
        <button
          className="app-button mb-4"
          disabled={purchaseBusy}
          onClick={() => setPurchaseRetry((v) => v + 1)}
        >
          Retry purchase totals
        </button>
      )}
      <p className="mb-3 text-xs text-muted-text">
        Purchase totals are from Aarla. Verified GYVFT gift payments are shown
        separately; these amounts may overlap.
      </p>
      <div className="min-h-48 w-full overflow-x-auto" aria-busy={busy}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Customer accounts, purchase totals, rewards, gifts and open requests
          </caption>
          <thead>
            <tr>
              {[
                "Customer",
                "Total purchased · Aarla",
                "GYVFT paid",
                "Rewards",
                "Gifts",
                "Open requests",
                "Account",
                "Actions",
              ].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="whitespace-nowrap border-b border-border px-3 py-4 font-medium"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!busy &&
              data?.customers.map((c) => {
                const purchase = purchases?.[c.id];
                return (
                  <tr key={c.id}>
                    <th
                      scope="row"
                      className="min-w-48 border-b border-border p-3 font-normal"
                    >
                      <span className="font-medium">{c.name || c.email}</span>
                      <span className="mt-1 block break-all text-xs text-muted-text">
                        {c.email}
                      </span>
                    </th>
                    <td className="min-w-36 border-b border-border p-3">
                      {purchase?.state === "confirmed" ? (
                        <>
                          {money(
                            purchase.amountPaise!,
                            purchase.currency || "INR",
                          )}
                          <span className="block text-xs text-muted-text">
                            {purchase.orders} orders
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-text">
                          {purchase?.state === "sample"
                            ? "Sample account"
                            : purchaseBusy
                              ? "Checking…"
                              : "Not confirmed"}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap border-b border-border p-3">
                      {money(c.verified_paid_paise)}
                      <span className="block text-xs text-muted-text">
                        Verified payments
                      </span>
                    </td>
                    <td className="min-w-36 border-b border-border p-3">
                      {!data.rewardsInstalled ? (
                        <span className="text-muted-text">Setup pending</span>
                      ) : !c.wallets ? (
                        <span className="text-muted-text">No wallet yet</span>
                      ) : (
                        <>
                          <span className="font-medium">
                            {c.rewards_available} available
                          </span>
                          <span className="block text-xs text-muted-text">
                            {c.rewards_pending} pending · {c.rewards_reserved}{" "}
                            reserved
                          </span>
                          {c.reward_update_due && (
                            <span className="block text-xs text-muted-text">
                              Recalculation due
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="border-b border-border p-3">
                      {c.gifts}
                      <span className="block whitespace-nowrap text-xs text-muted-text">
                        {c.delivered} delivered
                      </span>
                    </td>
                    <td className="border-b border-border p-3">
                      <button
                        type="button"
                        className="app-button"
                        disabled={!c.open_requests}
                        onClick={() => onOpen(c.email)}
                      >
                        {c.open_requests} open
                      </button>
                    </td>
                    <td className="min-w-32 border-b border-border p-3">
                      <span className="app-badge">
                        {!c.is_active
                          ? "Inactive"
                          : c.setup_pending
                            ? "Setup pending"
                            : "Active"}
                      </span>
                      {c.setup_email_state && (
                        <span className="mt-1 block text-xs text-muted-text">
                          Setup email: {c.setup_email_state}
                        </span>
                      )}
                    </td>
                    <td className="min-w-44 border-b border-border p-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="app-button"
                          onClick={() => onRewards(c)}
                        >
                          View rewards
                        </button>
                        <button
                          type="button"
                          className="app-button"
                          onClick={() => onGifts(c.email)}
                        >
                          View gifts
                        </button>
                      </div>
                      <CustomerWhatsApp customer={c} />
                      <details className="mt-2">
                        <summary className="app-button quiet cursor-pointer">
                          Account actions
                        </summary>
                        <div className="mt-2 grid min-w-48 gap-3">
                          <OperationsCustomerIntake
                            post={intakePost}
                            initialCustomer={c}
                            withRequirement
                            onSaved={async () => setLocalRevision((v) => v + 1)}
                            onOpenRequest={onRequest}
                          />
                          {c.setup_pending && (
                            <CustomerSetupEmail
                              accountId={c.id}
                              post={intakePost}
                            />
                          )}
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {!busy && data && !data.customers.length && (
          <p className="py-8 text-sm text-muted-text">
            No customer accounts match this search.
          </p>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-text">
          Gifts counts confirmed gift projects. Open requests includes enquiries
          and gifts in progress.
        </p>
        <div className="app-actions">
          <button
            className="app-button"
            disabled={busy || page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous customers
          </button>
          <button
            className="app-button"
            disabled={busy || !data?.hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            Next customers
          </button>
        </div>
      </div>
    </section>
  );
}

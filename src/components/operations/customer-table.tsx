"use client";
import { useEffect, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { CustomerScreen } from "./customer-screen";
import "./customers.css";
import { CustomerWhatsApp } from "./customer-whatsapp";
import { type IntakePost } from "./customer-intake";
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
  rewardsPost,
  onRequest,
}: {
  post: Post;
  intakePost: IntakePost;
  revision: number;
  onGifts: (email: string) => void;
  onOpen: (email: string) => void;
  rewardsPost: Post;
  onRequest: (id: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<OperationsCustomerRow | null>(null);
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
  if (selected) {
    const current =
      data?.customers.find((c) => c.id === selected.id) || selected;
    return (
      <CustomerScreen
        customer={current}
        purchase={purchases?.[current.id]}
        post={post}
        rewardsPost={rewardsPost}
        intakePost={intakePost}
        onBack={() => {
          setSelected(null);
          setLocalRevision((v) => v + 1);
        }}
        onRequest={onRequest}
        onChanged={() => setLocalRevision((v) => v + 1)}
      />
    );
  }
  return (
    <section className="app-panel ops-customers" aria-label="Customer accounts">
      <form
        className="ops-customer-search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(input.trim());
          setPage(0);
          setLocalRevision((v) => v + 1);
        }}
      >
        <label className="sr-only" htmlFor="ops-customer-search">
          Find a customer
        </label>
        <input
          id="ops-customer-search"
          className="app-input"
          placeholder="Search name or email"
          maxLength={120}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="app-button primary">
          <Search size={16} aria-hidden="true" />
          Search
        </button>
      </form>
      {(busy || purchaseBusy || message || purchaseError) && (
        <p role="status" className="ops-customer-status">
          {(busy || purchaseBusy) && (
            <LoaderCircle
              size={14}
              className="animate-spin"
              aria-hidden="true"
            />
          )}
          {busy
            ? "Loading customers…"
            : message || (purchaseBusy ? "Checking purchases…" : purchaseError)}
          {purchaseError && (
            <button
              className="app-button"
              disabled={purchaseBusy}
              onClick={() => setPurchaseRetry((v) => v + 1)}
            >
              Retry purchase totals
            </button>
          )}
        </p>
      )}
      <table className="ops-customer-table" aria-busy={busy}>
        <caption className="sr-only">
          Customer accounts, purchase totals, rewards, gifts and open requests
        </caption>
        <colgroup>
          <col className="ops-col-name" />
          <col className="ops-col-purchases" />
          <col className="ops-col-points" />
          <col className="ops-col-count" />
          <col className="ops-col-count" />
          <col className="ops-col-contact" />
        </colgroup>
        <thead>
          <tr>
            <th>Customer</th>
            <th
              className="ops-customer-secondary"
              title="Aarla lifetime purchases. GYVFT verified payments are separate in the customer screen."
            >
              Purchased
            </th>
            <th title="Available reward points. Pending and reserved points appear in the customer screen.">
              Points
            </th>
            <th
              className="ops-customer-secondary"
              title="Confirmed gift projects"
            >
              Gifts
            </th>
            <th
              className="ops-customer-secondary"
              title="Open enquiries and gifts in progress"
            >
              Open
            </th>
            <th>WhatsApp</th>
          </tr>
        </thead>
        <tbody>
          {!busy &&
            data?.customers.map((c) => {
              const purchase = purchases?.[c.id];
              return (
                <tr key={c.id}>
                  <th scope="row">
                    <button
                      className="ops-customer-name"
                      title="Open customer"
                      onClick={() => setSelected(c)}
                    >
                      {c.name || c.email}
                    </button>
                    <span className="ops-customer-email" title={c.email}>
                      {c.email}
                    </span>
                  </th>
                  <td className="ops-customer-secondary">
                    {purchase?.state === "confirmed" ? (
                      <>
                        <span>
                          {money(
                            purchase.amountPaise!,
                            purchase.currency || "INR",
                          )}
                        </span>
                        <small>{purchase.orders} orders</small>
                      </>
                    ) : (
                      <span className="ops-cell-muted">
                        {purchase?.state === "sample"
                          ? "Sample"
                          : purchaseBusy
                            ? "Checking…"
                            : "Not confirmed"}
                      </span>
                    )}
                  </td>
                  <td>
                    <button
                      className="ops-customer-value"
                      title={
                        c.wallets
                          ? `${c.rewards_pending} pending · ${c.rewards_reserved} reserved`
                          : "No rewards wallet yet"
                      }
                      onClick={() => {
                        setSelected(c);
                      }}
                    >
                      {c.wallets ? c.rewards_available : "—"}
                    </button>
                  </td>
                  <td className="ops-customer-secondary">
                    <button
                      className="ops-customer-value"
                      onClick={() => onGifts(c.email)}
                    >
                      {c.gifts}
                    </button>
                  </td>
                  <td className="ops-customer-secondary">
                    {c.open_requests ? (
                      <button
                        className="ops-customer-value"
                        onClick={() => onOpen(c.email)}
                      >
                        {c.open_requests}
                      </button>
                    ) : (
                      0
                    )}
                  </td>
                  <td>
                    <CustomerWhatsApp customer={c} compact />
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      {!busy && data && !data.customers.length && (
        <p className="py-6 text-sm text-muted-text">No customers found.</p>
      )}
      <div className="ops-customer-pagination">
        <span>Page {page + 1}</span>
        <div>
          <button
            className="app-button"
            disabled={busy || !page}
            onClick={() => setPage((v) => v - 1)}
          >
            Previous
          </button>
          <button
            className="app-button"
            disabled={busy || !data?.hasMore}
            onClick={() => setPage((v) => v + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}

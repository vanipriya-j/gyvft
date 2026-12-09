"use client";
import { useEffect, useState } from "react";
import {
  LoaderCircle,
  Search,
  ArrowUp,
  ArrowDown,
  ChevronsUpDown,
} from "lucide-react";
import { CustomerScreen } from "./customer-screen";
import "./customers.css";
import { CustomerWhatsApp } from "./customer-whatsapp";
import { CustomerOutreach } from "./customer-outreach";
import { CustomerSetupEmail, type IntakePost } from "./customer-intake";
import type { WhatsAppMessageKind } from "@/lib/customer/whatsapp-messages";
import type {
  OperationsCustomerPage,
  OperationsCustomerRow,
  PurchaseTotal,
  CustomerSort,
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
  const [acceptedInvitations, setAcceptedInvitations] = useState<
    Record<string, true>
  >({});
  const [whatsappMarks, setWhatsAppMarks] = useState<
    Record<string, Partial<OperationsCustomerRow>>
  >({});
  function markWhatsApp(
    accountId: string,
    kind: WhatsAppMessageKind,
    markedAt: string,
  ) {
    const field =
      kind === "introduction"
        ? "whatsapp_introduction_sent_at"
        : "whatsapp_signup_sent_at";
    setWhatsAppMarks((current) => ({
      ...current,
      [accountId]: { ...current[accountId], [field]: markedAt },
    }));
  }
  function outreachCustomer(customer: OperationsCustomerRow) {
    return {
      ...customer,
      ...whatsappMarks[customer.id],
      ...(acceptedInvitations[customer.id]
        ? { setup_email_state: "sent" }
        : {}),
    };
  }
  const [sort, setSort] = useState<CustomerSort>({
    key: "recent",
    direction: "desc",
  });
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
      post(
        {
          op: "customer_accounts",
          query,
          page,
          sort: sort.key,
          direction: sort.direction,
        },
        controller.signal,
      )
        .then((r) => {
          if (!controller.signal.aborted) {
            setData(r as unknown as OperationsCustomerPage);
            if (r.purchases)
              setPurchases(r.purchases as Record<string, PurchaseTotal>);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) setMessage(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    });
    return () => controller.abort();
  }, [post, query, page, revision, localRevision, sort]);
  useEffect(() => {
    if (!data?.customers.length || data.purchases) return;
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
  function changeSort(key: CustomerSort["key"]) {
    setPage(0);
    setSort((s) => ({
      key,
      direction:
        s.key === key && s.direction === "asc"
          ? "desc"
          : s.key === key
            ? "asc"
            : key === "name"
              ? "asc"
              : "desc",
    }));
  }
  function sortHeader(
    key: CustomerSort["key"],
    label: string,
    title: string,
    secondary = false,
  ) {
    const active = sort.key === key,
      Icon = active
        ? sort.direction === "asc"
          ? ArrowUp
          : ArrowDown
        : ChevronsUpDown;
    return (
      <th
        className={secondary ? "ops-customer-secondary" : undefined}
        aria-sort={
          active
            ? sort.direction === "asc"
              ? "ascending"
              : "descending"
            : "none"
        }
        title={title}
      >
        <button
          className="ops-sort-button"
          disabled={busy}
          onClick={() => changeSort(key)}
          aria-label={`Sort by ${label.toLowerCase()}`}
        >
          <span>{label}</span>
          <Icon className="ops-sort-icon" size={12} aria-hidden="true" />
        </button>
      </th>
    );
  }
  if (selected) {
    const customer =
      data?.customers.find((c) => c.id === selected.id) || selected;
    const current = outreachCustomer(customer);
    return (
      <CustomerScreen
        customer={current}
        purchase={purchases?.[current.id]}
        phoneLoading={!purchases && !purchaseError}
        post={post}
        rewardsPost={rewardsPost}
        intakePost={intakePost}
        onBack={() => {
          setSelected(null);
          setLocalRevision((v) => v + 1);
        }}
        onRequest={onRequest}
        onChanged={() => setLocalRevision((v) => v + 1)}
        onWhatsAppMarked={(kind, markedAt) =>
          markWhatsApp(current.id, kind, markedAt)
        }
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
            ? sort.key === "purchased"
              ? "Sorting Aarla purchases…"
              : "Loading customers…"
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
            {sortHeader("name", "Customer", "Sort customers by name")}
            {sortHeader(
              "purchased",
              "Purchased",
              "Aarla lifetime purchases, grouped by currency. Unconfirmed totals appear last.",
              true,
            )}
            {sortHeader(
              "points",
              "Points",
              "Available reward points. Pending and reserved points appear in the customer screen.",
            )}
            {sortHeader("gifts", "Gifts", "Confirmed gift projects", true)}
            {sortHeader(
              "open",
              "Open",
              "Open enquiries and gifts in progress",
              true,
            )}
            <th title="Suggested order: WhatsApp introduction, setup email, WhatsApp signup">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {!busy &&
            data?.customers.map((customer) => {
              const c = outreachCustomer(customer);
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
                      {c.wallets ? (c.rewards_available || !c.rewards_pending ? c.rewards_available : `${c.rewards_pending} pending`) : "—"}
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
                    <div className="ops-customer-row-actions">
                      <CustomerWhatsApp
                        customer={c}
                        savedPhone={purchases?.[c.id]?.phone}
                        phoneLoading={!purchases && !purchaseError}
                        post={post}
                        onMarked={(kind, markedAt) =>
                          markWhatsApp(c.id, kind, markedAt)
                        }
                        emailAction={
                          c.setup_pending ? (
                            <CustomerSetupEmail
                              accountId={c.id}
                              post={intakePost}
                              compact
                              alreadyAccepted={c.setup_email_state === "sent"}
                              acceptedAt={c.setup_email_sent_at}
                              retryRequestId={
                                c.setup_email_state !== "sent"
                                  ? c.setup_email_request_id
                                  : undefined
                              }
                              onAccepted={() =>
                                setAcceptedInvitations((current) => ({
                                  ...current,
                                  [c.id]: true,
                                }))
                              }
                            />
                          ) : undefined
                        }
                        compact
                      />
                      <CustomerOutreach
                        accountId={c.id}
                        name={c.name || c.email}
                        phone={purchases?.[c.id]?.phone}
                        post={post}
                        compact
                      />
                    </div>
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

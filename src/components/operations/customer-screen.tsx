"use client";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { CustomerWhatsApp } from "./customer-whatsapp";
import { CustomerOutreach } from "./customer-outreach";
import {
  CustomerSetupEmail,
  OperationsCustomerIntake,
  type IntakePost,
} from "./customer-intake";
import { CustomerRewards } from "./customer-rewards";
import { CustomerMerge } from "./customer-merge";
import type {
  OperationsCustomerRow,
  PurchaseTotal,
} from "@/lib/customer/operations-customer-model";
import { stages } from "@/lib/customer/model";
import type { WhatsAppMessageKind } from "@/lib/customer/whatsapp-messages";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
export function CustomerScreen({
  customer,
  purchase,
  phoneLoading = false,
  post,
  rewardsPost,
  intakePost,
  onBack,
  onRequest,
  onChanged,
  onWhatsAppMarked,
}: {
  customer: OperationsCustomerRow;
  purchase?: PurchaseTotal;
  phoneLoading?: boolean;
  post: Post;
  rewardsPost: Post;
  intakePost: IntakePost;
  onBack: () => void;
  onRequest: (id: string) => Promise<void>;
  onChanged: () => void;
  onWhatsAppMarked: (kind: WhatsAppMessageKind, markedAt: string) => void;
}) {
  const [tab, setTab] = useState<"overview" | "rewards" | "gifts">("overview");
  const currency = (n: number, c = "INR") =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: c }).format(
      n / 100,
    );
  return (
    <section className="ops-person" aria-label="Customer details">
      <button className="app-button quiet" onClick={onBack}>
        <ArrowLeft size={16} />
        Customers
      </button>
      <div className="ops-person-heading">
        <div>
          <h2>{customer.name || customer.email}</h2>
          <p>{customer.email}</p>
        </div>
        <div className="ops-person-contact">
          <CustomerOutreach
            accountId={customer.id}
            name={customer.name || customer.email}
            phone={purchase?.phone}
            post={post}
          />
          <CustomerWhatsApp
            customer={customer}
            savedPhone={purchase?.phone}
            phoneLoading={phoneLoading}
            post={post}
            onMarked={onWhatsAppMarked}
          />
        </div>
      </div>
      <nav className="ops-person-tabs" aria-label="Customer sections">
        {(["overview", "rewards", "gifts"] as const).map((t) => (
          <button
            key={t}
            className={tab === t ? "is-active" : ""}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "overview"
              ? "Overview"
              : t === "rewards"
                ? "Rewards"
                : "Gifts"}
          </button>
        ))}
      </nav>
      {tab === "overview" && (
        <div className="ops-person-overview">
          <dl className="ops-person-metrics">
            <div>
              <dt>Aarla purchases</dt>
              <dd>
                {purchase?.state === "confirmed"
                  ? currency(purchase.amountPaise!, purchase.currency || "INR")
                  : purchase?.state === "sample"
                    ? "Sample account"
                    : "Not confirmed"}
              </dd>
            </div>
            <div>
              <dt>GYVFT paid</dt>
              <dd>{currency(customer.verified_paid_paise)}</dd>
            </div>
            <div>
              <dt>Available points</dt>
              <dd>{customer.rewards_available}</dd>
            </div>
            <div>
              <dt>Gifts</dt>
              <dd>{customer.gifts}</dd>
            </div>
            <div>
              <dt>Open requests</dt>
              <dd>{customer.open_requests}</dd>
            </div>
          </dl>
          <div className="ops-person-actions">
            <button className="app-button" onClick={() => setTab("rewards")}>
              Review points
            </button>
            <button className="app-button" onClick={() => setTab("gifts")}>
              View gifts
            </button>
            <OperationsCustomerIntake
              post={intakePost}
              initialCustomer={customer}
              withRequirement
              onSaved={async () => onChanged()}
              onOpenRequest={onRequest}
            />
          </div>
          {customer.setup_pending && (
            <div className="ops-person-invite">
              <h3>Account invitation</h3>
              <CustomerSetupEmail
                accountId={customer.id}
                post={intakePost}
                retryRequestId={
                  customer.setup_email_state !== "sent"
                    ? customer.setup_email_request_id
                    : undefined
                }
              />
            </div>
          )}
          <CustomerMerge
            customer={customer}
            post={intakePost}
            onMerged={onChanged}
          />
        </div>
      )}
      {tab === "rewards" && (
        <CustomerRewards
          key={customer.id}
          post={rewardsPost}
          initialSearch={customer.email}
          initialTarget={customer.reward_target}
          embedded
          onChanged={onChanged}
        />
      )}
      {tab === "gifts" && (
        <CustomerGifts accountId={customer.id} post={post} onOpen={onRequest} />
      )}
    </section>
  );
}
function CustomerGifts({
  accountId,
  post,
  onOpen,
}: {
  accountId: string;
  post: Post;
  onOpen: (id: string) => Promise<void>;
}) {
  const [page, setPage] = useState(0),
    [result, setResult] = useState<{
      key: string;
      gifts?: { id: string; title: string; stage: number; kind: string }[];
      more?: boolean;
      error?: string;
    }>({ key: "" });
  const key = `${accountId}:${page}`;
  useEffect(() => {
    const controller = new AbortController();
    post({ op: "customer_gifts", accountId, page }, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            gifts: r.gifts as {
              id: string;
              title: string;
              stage: number;
              kind: string;
            }[],
            more: !!r.hasMore,
          });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            error: e instanceof Error ? e.message : "Gifts could not load.",
          });
      });
    return () => controller.abort();
  }, [accountId, page, key, post]);
  if (result.key !== key)
    return (
      <p role="status" className="py-5">
        Loading gifts…
      </p>
    );
  if (result.error) return <p role="alert">{result.error}</p>;
  return (
    <div className="py-4">
      <h3>Gifts & requests</h3>
      {!result.gifts?.length ? (
        <p className="py-4 text-muted-text">No gifts or requests yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {result.gifts.map((g) => (
            <li
              key={g.id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <div>
                <p className="font-medium">{g.title}</p>
                <p className="text-xs text-muted-text">
                  {stages[g.stage] || "In progress"}
                </p>
              </div>
              <button className="app-button" onClick={() => void onOpen(g.id)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="app-actions">
        <button
          className="app-button"
          disabled={!page}
          onClick={() => setPage((v) => v - 1)}
        >
          Previous
        </button>
        <button
          className="app-button"
          disabled={!result.more}
          onClick={() => setPage((v) => v + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

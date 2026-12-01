"use client";
import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, ClipboardCheck } from "lucide-react";
import type {
  OrderReviewDetails,
  OrderReviewInput,
  OrderReviewPreview,
} from "@/lib/rewards/order-review-model";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
export function OrderReview({
  customerId,
  orderId,
  post,
  onChanged,
  visible = true,
}: {
  customerId: string;
  orderId: string;
  post: Post;
  onChanged: () => void;
  visible?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [details, setDetails] = useState<OrderReviewDetails | null>(null),
    [decision, setDecision] = useState<"retail" | "exclude">("retail"),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [preview, setPreview] = useState<OrderReviewPreview | null>(null),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [saved, setSaved] = useState(false);
  const lock = useRef(false),
    action = useRef<OrderReviewInput | null>(null);
  function edit() {
    action.current = null;
    setPreview(null);
    setMessage("");
  }
  async function load() {
    if (lock.current) return;
    lock.current = true;
    setBusy("load");
    setMessage("");
    setPreview(null);
    setSaved(false);
    action.current = null;
    try {
      const r = await post({ op: "order_review_details", customerId, orderId }),
        d = r.result as OrderReviewDetails;
      setDetails(d);
      setAmount(d.complete ? (d.candidatePaise / 100).toFixed(2) : "");
      setDecision(d.blocked ? "exclude" : "retail");
      setReason("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The order could not load.");
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  async function run(apply = false) {
    if (lock.current || !details) return;
    lock.current = true;
    setBusy(apply ? "apply" : "preview");
    setMessage("");
    try {
      if (!apply) {
        if (reason.trim().length < 8)
          throw Error("Record a clear reason or evidence reference.");
        if (decision === "retail" && !/^\d+(?:\.\d{1,2})?$/.test(amount))
          throw Error("Enter a valid rupee amount with up to two decimals.");
        if (!action.current)
          action.current = {
            requestId: crypto.randomUUID(),
            customerId,
            orderId,
            providerHash: details.providerHash,
            decision,
            eligiblePaise:
              decision === "exclude" ? 0 : Math.round(Number(amount) * 100),
            reason: reason.trim(),
          };
        const r = await post({
          op: "order_review_preview",
          input: action.current,
        });
        setPreview(r.result as OrderReviewPreview);
      } else {
        if (!preview || !action.current) return;
        const r = await post({
          op: "order_review_apply",
          input: action.current,
          token: preview.token,
          confirm: true,
        });
        setMessage(String((r.result as { message: string }).message));
        setSaved(true);
        setPreview(null);
      }
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "The review could not be confirmed. Retry the same review.",
      );
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        setOpen(value);
        if (!value && saved) onChanged();
      }}
    >
      <Dialog.Trigger asChild>
        <button
          hidden={!visible}
          className="app-button ops-order-review-trigger mt-2 mb-3"
          onClick={() => {
            setDetails(null);
            void load();
          }}
        >
          <ClipboardCheck size={15} aria-hidden="true" />
          Review order
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="app-dialog-overlay" />
        <Dialog.Content className="app-dialog ops-order-review">
          <Dialog.Title>Review order rewards</Dialog.Title>
          <Dialog.Description className="text-sm text-muted-text mt-2">
            Check this sale, record the decision and preview its rewards before
            applying. Only this order is approved for allocation.
          </Dialog.Description>
          <Dialog.Close
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center"
            disabled={!!busy}
            aria-label="Close order review"
          >
            <X size={20} />
          </Dialog.Close>
          {busy === "load" && (
            <p role="status" className="py-6">
              Loading this order from Aarla…
            </p>
          )}
          {!details && busy !== "load" && (
            <button className="app-button mt-4" onClick={() => void load()}>
              Retry order details
            </button>
          )}
          {details && (
            <>
              <div className="flex items-center justify-between gap-3 mt-5">
                <h3>{details.name}</h3>
                <button
                  type="button"
                  className="app-button"
                  disabled={!!busy}
                  onClick={() => void load()}
                >
                  Reload order
                </button>
              </div>
              <p className="text-xs text-muted-text mt-1">
                {details.paymentStatus} ·{" "}
                {details.source === "shopify_draft_order"
                  ? "Created in Shopify admin (draft order)"
                  : details.source}
              </p>
              <ul className="my-4 text-sm">
                {details.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-3 py-1">
                    <span>
                      {l.quantity} × {l.title}
                    </span>
                    <span>{money(l.originalPaise)}</span>
                  </li>
                ))}
              </ul>
              <dl className="ops-order-amounts">
                {[
                  ["Merchandise before discounts", details.originalPaise],
                  ["Discounts", -details.discountPaise],
                  ["Included GST", -details.includedTaxPaise],
                  ["Merchandise to review", details.candidatePaise],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{money(Number(value) || 0)}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-text mt-3">
                Current rate: 1 point per {money(details.ratePaise)}. Whole
                points carry across the customer’s orders.
              </p>
              <p className="text-sm mt-3">{details.policyReason}</p>
              {!details.complete && (
                <p className="app-soft mt-3 text-sm">
                  The retained merchandise amount needs a manual check. Confirm
                  it in Shopify before entering the eligible amount.
                </p>
              )}
              {details.blocked && (
                <p className="app-soft mt-3 text-sm">
                  Current policy prevents a retail approval for this order. You
                  can record an exclusion; no points will be awarded.
                </p>
              )}
              <a
                className="inline-flex my-3 text-sm underline"
                href={`https://admin.shopify.com/store/aarla-merch/orders/${orderId.split("/").at(-1)}`}
                target="_blank"
                rel="noreferrer"
              >
                Open Shopify order
              </a>
              {!saved && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run();
                  }}
                  className="grid gap-3 mt-3"
                >
                  <label className="text-sm">
                    Decision
                    <select
                      aria-label="Decision"
                      className="app-input mt-1"
                      value={decision}
                      disabled={!!busy}
                      onChange={(e) => {
                        setDecision(e.target.value as "retail" | "exclude");
                        edit();
                      }}
                    >
                      <option value="retail" disabled={details.blocked}>
                        Approve retail rewards
                      </option>
                      <option value="exclude">Exclude from rewards</option>
                    </select>
                  </label>
                  {decision === "retail" && (
                    <label className="text-sm">
                      Confirmed eligible merchandise (₹)
                      <input
                        className="app-input mt-1"
                        inputMode="decimal"
                        required
                        value={amount}
                        disabled={!!busy}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          edit();
                        }}
                      />
                    </label>
                  )}
                  <label className="text-sm">
                    Reason / evidence reference
                    <textarea
                      className="app-input mt-1"
                      rows={3}
                      minLength={8}
                      maxLength={500}
                      required
                      disabled={!!busy}
                      value={reason}
                      onChange={(e) => {
                        setReason(e.target.value);
                        edit();
                      }}
                      placeholder="For example: Retail sale confirmed from the paid invoice"
                    />
                  </label>
                  <button className="app-button" disabled={!!busy}>
                    {busy === "preview"
                      ? "Preparing preview…"
                      : "Preview review"}
                  </button>
                </form>
              )}
              {preview && (
                <div
                  className="ops-point-preview"
                  aria-label="Order review preview"
                >
                  <p>
                    <strong>
                      {preview.beforeAvailable} → {preview.afterAvailable}
                    </strong>{" "}
                    available points
                  </p>
                  <p className="text-sm mt-2">
                    Pending: {preview.beforePending} → {preview.afterPending}{" "}
                    points · {preview.earnedChange >= 0 ? "+" : ""}
                    {preview.earnedChange} recorded order points
                  </p>
                  {!!preview.debt && (
                    <p className="text-sm mt-2">
                      The resulting adjustment debt is {preview.debt} points.
                    </p>
                  )}
                  <p className="text-sm mt-2">
                    {preview.decision === "retail"
                      ? "Approve and allocate this order using the confirmed merchandise amount."
                      : "Exclude this order from rewards."}
                  </p>
                  <div className="app-actions">
                    <button
                      className="app-button primary"
                      disabled={!!busy}
                      onClick={() => void run(true)}
                    >
                      {busy === "apply"
                        ? "Applying…"
                        : preview.decision === "retail"
                          ? "Approve & allocate order"
                          : "Confirm exclusion"}
                    </button>
                    <button
                      className="app-button"
                      disabled={!!busy}
                      onClick={() => {
                        setPreview(null);
                        action.current = null;
                      }}
                    >
                      Cancel preview
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          <p className="mt-4 text-sm" role="status">
            {message}
          </p>
          {saved && (
            <Dialog.Close className="app-button primary mt-4">
              Done
            </Dialog.Close>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

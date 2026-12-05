"use client";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, LoaderCircle, Phone, X } from "lucide-react";
import {
  outcomeLabels,
  templateOutcomes,
  type CallOutreach,
  type CallOutcome,
  type CallTemplate,
} from "@/lib/customer/call-outreach-model";

type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const time = (v: string) =>
  new Date(v).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
export function CustomerOutreach({
  accountId,
  name,
  phone,
  post,
  compact = false,
}: {
  accountId: string;
  name: string;
  phone?: string | null;
  post: Post;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [template, setTemplate] = useState<CallTemplate>("initial_followup");
  const [data, setData] = useState<CallOutreach | null>(null),
    [loading, setLoading] = useState(false);
  const [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0),
    [copied, setCopied] = useState(false),
    [pendingSave, setPendingSave] = useState(false);
  const pending = useRef<Record<string, unknown> | null>(null),
    lock = useRef(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setData(null);
      setError("");
      setCopied(false);
      try {
        const result = await post(
          { op: "customer_outreach", account_id: accountId, template },
          controller.signal,
        );
        if (!controller.signal.aborted)
          setData(result.outreach as CallOutreach);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Outreach could not be loaded.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    });
    return () => controller.abort();
  }, [open, template, accountId, post, revision]);
  async function record(outcome?: CallOutcome) {
    if (lock.current) return;
    if (!pending.current) {
      if (!data?.eligible || !data.basis || !outcome) return;
      pending.current = {
        op: "record_customer_outreach",
        account_id: accountId,
        template,
        basis: data.basis,
        outcome,
        request_id: crypto.randomUUID(),
        confirm: true,
      };
      setPendingSave(true);
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await post(pending.current);
      if (
        typeof result.recordedAt !== "string" ||
        !Number.isFinite(Date.parse(result.recordedAt))
      )
        throw Error("The save could not be confirmed. Retry this outcome.");
      setSaved(
        `${outcomeLabels[pending.current.outcome as CallOutcome]} · ${time(result.recordedAt)} IST`,
      );
      pending.current = null;
      setPendingSave(false);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The outcome could not be saved. Retry this outcome.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(data?.script || "");
      setCopied(true);
    } catch {
      setError("The script could not be copied. Select the text to copy it.");
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!lock.current) {
          setOpen(v);
          if (v) setSaved("");
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={compact ? "ops-contact-button" : "app-button"}
          aria-label={`Outreach for ${name}`}
          title="Call scripts and recorded outcomes"
        >
          <Phone size={14} aria-hidden="true" /> Outreach
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="app-dialog-overlay" />
        <Dialog.Content className="app-dialog ops-call-dialog">
          <Dialog.Title className="pr-10 font-serif text-2xl">
            Outreach
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-text">
            {name}
          </Dialog.Description>
          <Dialog.Close
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center"
            aria-label="Close outreach"
            disabled={busy}
          >
            <X size={20} />
          </Dialog.Close>
          <div className="ops-call-contact">
            {phone && /^\+\d{8,15}$/.test(phone) ? (
              <a href={`tel:${phone}`} className="app-button">
                <Phone size={14} />
                {phone}
              </a>
            ) : (
              <span className="text-sm text-muted-text">
                No saved customer number available.
              </span>
            )}
          </div>
          <div className="ops-call-templates" aria-label="Outreach templates">
            <button
              type="button"
              aria-pressed={template === "initial_followup"}
              disabled={busy || pendingSave}
              onClick={() => {
                setTemplate("initial_followup");
                setSaved("");
              }}
            >
              Initial follow-up<small>4 days after email</small>
            </button>
            <button
              type="button"
              aria-pressed={template === "order_feedback"}
              disabled={busy || pendingSave}
              onClick={() => {
                setTemplate("order_feedback");
                setSaved("");
              }}
            >
              Order feedback<small>Delivered 1–7 days ago</small>
            </button>
          </div>
          {loading && (
            <p className="ops-call-loading" role="status">
              <LoaderCircle size={16} className="animate-spin" />
              Checking customer records…
            </p>
          )}
          {saved && (
            <p className="ops-call-saved" role="status">
              <Check size={16} />
              Saved: {saved}
            </p>
          )}
          {error && (
            <p className="mt-4 text-sm text-action" role="alert">
              {error}
            </p>
          )}
          {pendingSave && (
            <button
              type="button"
              className="app-button primary mt-3"
              disabled={busy}
              onClick={() => void record()}
            >
              {busy ? "Saving…" : "Retry saving this outcome"}
            </button>
          )}
          {!loading && error && !pendingSave && (
            <button
              type="button"
              className="app-button mt-3"
              onClick={() => setRevision((v) => v + 1)}
            >
              Retry loading
            </button>
          )}
          {data && !loading && (
            <>
              {!data.eligible && (
                <div className="app-soft mt-4" role="status">
                  <p>{data.reason}</p>
                  {data.dueAt && (
                    <p className="mt-2 text-sm">
                      Available {time(data.dueAt)} IST
                    </p>
                  )}
                </div>
              )}
              {data.eligible && (
                <>
                  <p className="ops-call-evidence">
                    {data.order
                      ? `${data.order.name} · Delivered ${time(data.order.deliveredAt)} IST`
                      : data.emailSentAt
                        ? `Invitation sent ${time(data.emailSentAt)} IST`
                        : ""}
                  </p>
                  <div className="ops-call-script-heading">
                    <h3>Calling script</h3>
                    <button
                      type="button"
                      className="app-button quiet"
                      onClick={() => void copy()}
                    >
                      <Copy size={14} />
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <div className="ops-call-script">
                    {data.script.split("\n\n").map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                  {(data.products.length > 0 || data.purchaseWarning) && (
                    <details className="ops-call-products">
                      <summary>
                        {data.order
                          ? "Items in this order"
                          : "Previous purchases"}
                      </summary>
                      <ul>
                        {data.products.map((p) => (
                          <li key={p.title}>
                            {p.title} <span>× {p.quantity}</span>
                          </li>
                        ))}
                      </ul>
                      {data.purchaseWarning && (
                        <p className="mt-2 text-sm text-muted-text">
                          {data.purchaseWarning}
                        </p>
                      )}
                    </details>
                  )}
                  {!saved && (
                    <section
                      className="ops-call-outcomes"
                      aria-label="Record call outcome"
                    >
                      <h3>Record outcome</h3>
                      <div>
                        {templateOutcomes[template].map((o) => (
                          <button
                            type="button"
                            key={o}
                            className="app-button"
                            disabled={busy || pendingSave}
                            onClick={() => void record(o)}
                          >
                            {outcomeLabels[o]}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {saved && (
                    <button
                      type="button"
                      className="app-button mt-4"
                      onClick={() => setSaved("")}
                    >
                      Record another call
                    </button>
                  )}
                </>
              )}
              {data.history.length > 0 && (
                <details className="ops-call-history">
                  <summary>Recent outreach · {data.history.length}</summary>
                  <ul>
                    {data.history.map((h) => (
                      <li key={h.id}>
                        <strong>{outcomeLabels[h.outcome]}</strong>
                        <span>
                          {h.template === "initial_followup"
                            ? "Initial follow-up"
                            : "Order feedback"}{" "}
                          · {h.operator} · {time(h.recordedAt)} IST
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

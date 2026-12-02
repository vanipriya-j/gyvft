"use client";
import { useId, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Check, LoaderCircle } from "lucide-react";
import { WhatsAppIcon } from "./whatsapp-icon";
import {
  customerWhatsAppMessage,
  whatsAppDraftUrl,
  type WhatsAppMessageKind,
} from "@/lib/customer/whatsapp-messages";
import type { OperationsCustomerRow } from "@/lib/customer/operations-customer-model";
export function CustomerWhatsApp({
  customer,
  compact = false,
  savedPhone,
  phoneLoading = false,
  emailAction,
  post,
  onMarked,
}: {
  customer: OperationsCustomerRow;
  compact?: boolean;
  savedPhone?: string | null;
  phoneLoading?: boolean;
  emailAction?: ReactNode;
  post: (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onMarked?: (kind: WhatsAppMessageKind, markedAt: string) => void;
}) {
  const [kind, setKind] = useState<WhatsAppMessageKind | null>(null),
    [message, setMessage] = useState(""),
    [phoneOverride, setPhone] = useState<string | null>(null),
    [error, setError] = useState("");
  const [markBusy, setMarkBusy] = useState(false);
  const [marks, setMarks] = useState<
    Partial<Record<WhatsAppMessageKind, string>>
  >({});
  const markLock = useRef(false),
    markId = useRef<string | null>(null);
  const sentAt = (k: WhatsAppMessageKind) =>
    marks[k] ||
    (k === "introduction"
      ? customer.whatsapp_introduction_sent_at
      : customer.whatsapp_signup_sent_at);
  const sentTitle = (k: WhatsAppMessageKind) =>
    sentAt(k)
      ? ` · Marked sent ${new Date(sentAt(k)!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`
      : "";
  const phone = phoneOverride ?? savedPhone ?? "";
  const phoneId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  function open(k: WhatsAppMessageKind, button: HTMLButtonElement) {
    opener.current = button;
    setKind(k);
    setMessage(customerWhatsAppMessage(k, customer));
    setPhone(null);
    setError("");
    markId.current = null;
  }
  function launch() {
    try {
      if (phoneLoading && !phone.trim()) return;
      if (!message.trim())
        throw Error("Add a message before opening WhatsApp.");
      const url = whatsAppDraftUrl(message, phone);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check the number and message.",
      );
    }
  }
  async function markSent() {
    if (!kind || markLock.current) return;
    markLock.current = true;
    setMarkBusy(true);
    setError("");
    const markedKind = kind;
    try {
      markId.current ||= crypto.randomUUID();
      const result = await post({
        op: "whatsapp_mark_sent",
        account_id: customer.id,
        kind: markedKind,
        request_id: markId.current,
        confirm: true,
      });
      const markedAt = String(result.markedAt);
      if (!Number.isFinite(new Date(markedAt).getTime()))
        throw new Error("The sent mark could not be confirmed. Try again.");
      setMarks((current) => ({ ...current, [markedKind]: markedAt }));
      onMarked?.(markedKind, markedAt);
      setKind(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The sent mark could not be saved. Try again.",
      );
    } finally {
      markLock.current = false;
      setMarkBusy(false);
    }
  }
  return (
    <>
      <div className={compact ? "ops-customer-contact" : "ops-person-contact"}>
        <button
          type="button"
          className={compact ? "ops-contact-button" : "app-button"}
          aria-label="WhatsApp introduction"
          title={"1. WhatsApp introduction" + sentTitle("introduction")}
          onClick={(e) => open("introduction", e.currentTarget)}
        >
          <WhatsAppIcon />
          {compact ? "Intro" : "WhatsApp introduction"}
          {sentAt("introduction") && (
            <Check
              size={12}
              className="ops-sent-check"
              data-outreach-sent="introduction"
              aria-hidden="true"
            />
          )}
        </button>
        {emailAction}
        <button
          type="button"
          className={compact ? "ops-contact-button" : "app-button"}
          aria-label="WhatsApp signup"
          title={"3. WhatsApp signup" + sentTitle("signup")}
          onClick={(e) => open("signup", e.currentTarget)}
        >
          <WhatsAppIcon />
          {compact ? "Signup" : "WhatsApp signup"}
          {sentAt("signup") && (
            <Check
              size={12}
              className="ops-sent-check"
              data-outreach-sent="signup"
              aria-hidden="true"
            />
          )}
        </button>
      </div>
      <Dialog.Root
        open={!!kind}
        onOpenChange={(v) => {
          if (!v && !markLock.current) setKind(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="app-dialog-overlay" />
          <Dialog.Content
            className="app-dialog"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              opener.current?.focus();
            }}
          >
            <Dialog.Title className="pr-10 font-serif text-2xl">
              {kind === "introduction"
                ? "WhatsApp introduction"
                : "WhatsApp signup"}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-muted-text">
              For {customer.name || customer.email} · {customer.email}. Review
              the message, then send it from WhatsApp.
            </Dialog.Description>
            <Dialog.Close
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center"
              aria-label="Close WhatsApp message"
              disabled={markBusy}
            >
              <X size={20} />
            </Dialog.Close>
            {kind === "signup" &&
              customer.setup_pending &&
              customer.setup_email_state !== "sent" && (
                <p className="app-soft mt-4 text-sm">
                  Send their setup email first. It has not yet been accepted for
                  sending here.
                </p>
              )}
            <label className="mt-4 block text-sm" htmlFor={phoneId}>
              WhatsApp number
            </label>
            <input
              id={phoneId}
              aria-describedby={phoneId + "-hint"}
              className="app-input mt-2 w-full"
              type="tel"
              value={phone}
              maxLength={40}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91…"
            />
            <span
              id={phoneId + "-hint"}
              className="mt-1 block text-xs text-muted-text"
            >
              {phoneLoading
                ? "Loading the customer’s saved number…"
                : savedPhone
                  ? "From their Aarla customer record. You can edit it for this message."
                  : "No saved customer number is available. Enter one with country code, or leave blank to choose a WhatsApp contact."}
            </span>
            <label className="mt-4 block text-sm">
              Message
              <textarea
                className="app-input mt-2 min-h-64 w-full"
                value={message}
                rows={8}
                maxLength={4000}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            {error && (
              <p className="mt-3 text-sm text-action" role="alert">
                {error}
              </p>
            )}
            <div className="app-actions mt-4">
              <button
                type="button"
                className="app-button primary"
                onClick={launch}
                disabled={markBusy || (phoneLoading && !phone.trim())}
              >
                Open WhatsApp
              </button>
              <button
                type="button"
                className="app-button"
                disabled={markBusy || !!(kind && sentAt(kind))}
                onClick={() => void markSent()}
              >
                {markBusy ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Check size={16} />
                )}
                {markBusy
                  ? "Saving…"
                  : kind && sentAt(kind)
                    ? "Already marked as sent"
                    : "I’ve sent it"}
              </button>
              <Dialog.Close className="app-button" disabled={markBusy}>
                Cancel
              </Dialog.Close>
            </div>
            <p className="mt-3 text-xs text-muted-text">
              After sending in WhatsApp, choose “I’ve sent it” to save your
              confirmation. You can also mark a message you sent earlier. This
              records your confirmation, not delivery or read receipts.
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

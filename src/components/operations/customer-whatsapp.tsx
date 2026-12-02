"use client";
import { useId, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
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
}: {
  customer: OperationsCustomerRow;
  compact?: boolean;
  savedPhone?: string | null;
  phoneLoading?: boolean;
}) {
  const [kind, setKind] = useState<WhatsAppMessageKind | null>(null),
    [message, setMessage] = useState(""),
    [phoneOverride, setPhone] = useState<string | null>(null),
    [error, setError] = useState("");
  const phone = phoneOverride ?? savedPhone ?? "";
  const phoneId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  function open(k: WhatsAppMessageKind, button: HTMLButtonElement) {
    opener.current = button;
    setKind(k);
    setMessage(customerWhatsAppMessage(k, customer));
    setPhone(null);
    setError("");
  }
  function launch() {
    try {
      if (phoneLoading && !phone.trim()) return;
      if (!message.trim())
        throw Error("Add a message before opening WhatsApp.");
      const url = whatsAppDraftUrl(message, phone);
      window.open(url, "_blank", "noopener,noreferrer");
      setKind(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check the number and message.",
      );
    }
  }
  return (
    <>
      <div className={compact ? "ops-customer-contact" : "ops-person-contact"}>
        <button
          type="button"
          className={compact ? "ops-contact-button" : "app-button"}
          aria-label="WhatsApp introduction"
          title="WhatsApp introduction"
          onClick={(e) => open("introduction", e.currentTarget)}
        >
          <WhatsAppIcon />
          {compact ? "Intro" : "WhatsApp introduction"}
        </button>
        <button
          type="button"
          className={compact ? "ops-contact-button" : "app-button"}
          aria-label="WhatsApp signup"
          title="WhatsApp signup"
          onClick={(e) => open("signup", e.currentTarget)}
        >
          <WhatsAppIcon />
          {compact ? "Signup" : "WhatsApp signup"}
        </button>
      </div>
      <Dialog.Root
        open={!!kind}
        onOpenChange={(v) => {
          if (!v) setKind(null);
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
            >
              <X size={20} />
            </Dialog.Close>
            {kind === "signup" &&
              customer.setup_pending &&
              customer.setup_email_state !== "sent" && (
                <p className="app-soft mt-4 text-sm">
                  Send their setup email from Account actions first. Its
                  delivery has not been confirmed here.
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
                disabled={phoneLoading && !phone.trim()}
              >
                Open WhatsApp
              </button>
              <Dialog.Close className="app-button">Cancel</Dialog.Close>
            </div>
            <p className="mt-3 text-xs text-muted-text">
              Opening WhatsApp does not mark this message as sent or read.
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

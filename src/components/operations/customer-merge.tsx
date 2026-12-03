"use client";
import { useRef, useState } from "react";
import { GitMerge, LoaderCircle, Search, X } from "lucide-react";
import type {
  AccountMergeInput,
  AccountMergePreview,
} from "@/lib/customer/account-merge-model";
import { isDemoAccount } from "@/lib/customer/demo-accounts";
type Customer = {
  id: string;
  email: string;
  name: string;
  is_active?: boolean;
};
type Post = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
export function CustomerMerge({
  customer,
  post,
  onMerged,
}: {
  customer: Customer;
  post: Post;
  onMerged: () => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [rows, setRows] = useState<Customer[]>([]),
    [duplicate, setDuplicate] = useState<Customer | null>(null),
    [preview, setPreview] = useState<AccountMergePreview | null>(null),
    [input, setInput] = useState<AccountMergeInput | null>(null),
    [approved, setApproved] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [completed, setCompleted] = useState(false);
  const lock = useRef(false);
  if (isDemoAccount(customer.id) || customer.is_active === false) return null;
  async function run(op: "search" | "preview" | "apply") {
    if (lock.current) return;
    if (op === "apply" && (!approved || !preview?.token || !input)) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (op === "search") {
        setDuplicate(null);
        setPreview(null);
        setApproved(false);
        setInput(null);
        const r = await post({ op: "customers", query });
        const matches = (r.customers as Customer[]).filter(
          (c) =>
            c.id !== customer.id &&
            c.is_active !== false &&
            !isDemoAccount(c.id),
        );
        setRows(matches);
        if (!matches.length)
          setMessage("No other matching active accounts found.");
      } else if (op === "preview" && duplicate) {
        const next = {
          keepId: customer.id,
          duplicateId: duplicate.id,
          keepEmail: customer.email,
          requestId: crypto.randomUUID(),
        };
        setInput(next);
        setApproved(false);
        const r = await post({ op: "merge_preview", input: next });
        setPreview(r.preview as AccountMergePreview);
      } else if (op === "apply") {
        const r = await post({
          op: "merge_apply",
          input,
          token: preview!.token,
          confirm: true,
        });
        setMessage(
          String(r.message) +
            (r.reverifyRewards
              ? " The customer will need to verify the rewards connection again."
              : ""),
        );
        setCompleted(true);
        setApproved(false);
        onMerged();
      }
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "Could not confirm the merge. Refresh and preview before retrying.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="mt-5 border-t border-border pt-4">
      <button
        className="app-button quiet"
        disabled={busy}
        onClick={() => {
          setOpen((v) => !v);
          setMessage("");
        }}
      >
        <GitMerge size={15} /> Merge duplicate account
      </button>
      {open && (
        <section
          aria-label="Merge duplicate account"
          className="mt-4 rounded-xl border border-border p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-serif text-xl">Keep this account</h3>
              <p className="mt-1 break-all font-medium">{customer.email}</p>
            </div>
            <button
              className="app-button quiet"
              aria-label="Close merge"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <X size={17} />
            </button>
          </div>
          {!completed && (
            <>
              <p className="app-muted mt-3">
                Repair an unclaimed account created with a mistyped email. Find
                the duplicate, then review what will move.
              </p>
              <form
                className="mt-4 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run("search");
                }}
              >
                <label className="app-label min-w-0 flex-1">
                  Duplicate name or email
                  <input
                    className="app-input"
                    required
                    minLength={2}
                    maxLength={120}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setRows([]);
                      setDuplicate(null);
                      setPreview(null);
                      setApproved(false);
                    }}
                    disabled={busy}
                  />
                </label>
                <button
                  className="app-button"
                  disabled={busy || query.trim().length < 2}
                >
                  <Search size={15} /> Find
                </button>
              </form>
              {!!rows.length && (
                <div className="mt-3 grid gap-2">
                  {rows.map((c) => (
                    <label
                      key={c.id}
                      className="flex min-w-0 items-start gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <input
                        type="radio"
                        name="merge-duplicate"
                        value={c.id}
                        checked={duplicate?.id === c.id}
                        disabled={busy}
                        onChange={() => {
                          setDuplicate(c);
                          setPreview(null);
                          setApproved(false);
                        }}
                      />
                      <span className="min-w-0">
                        <strong className="block">
                          {c.name || "Customer"}
                        </strong>
                        <span className="break-all">{c.email}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {duplicate && (
                <button
                  className="app-button mt-4"
                  disabled={busy}
                  onClick={() => void run("preview")}
                >
                  {busy ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <GitMerge size={15} />
                  )}{" "}
                  Preview merge
                </button>
              )}
              {preview && (
                <div className="mt-4 rounded-lg bg-olive/10 p-4 text-sm">
                  <p className="break-all">
                    <strong>Keep:</strong> {preview.keep.email}
                  </p>
                  <p className="mt-2 break-all">
                    <strong>Archive duplicate:</strong>{" "}
                    {preview.duplicate.email}
                  </p>
                  <p className="mt-3">
                    Move {preview.projects} gift/request records and retain{" "}
                    {preview.invitations} invitation records. The kept account’s
                    password stays unchanged. The duplicate’s old setup links
                    will stop working.
                  </p>
                  {preview.wallet && (
                    <p className="mt-3">
                      <strong>Existing wallet:</strong>{" "}
                      {preview.wallet.available} available ·{" "}
                      {preview.wallet.reserved} reserved ·{" "}
                      {preview.wallet.spent} used. Order-based points and
                      pending earnings stay unchanged.
                    </p>
                  )}
                  {!!preview.heldNotifications && (
                    <p className="mt-3">
                      Pause {preview.heldNotifications} unsent customer updates
                      at the old address. You can send fresh updates to the kept
                      address after merging.
                    </p>
                  )}
                  {preview.reverifyRewards && (
                    <p className="mt-3">
                      The transferred rewards connection will need email
                      verification before redemption. The Aarla customer email
                      must match the kept address.
                    </p>
                  )}
                  {preview.blockers.length ? (
                    <ul className="mt-3 list-disc pl-5" role="alert">
                      {preview.blockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      <label className="mt-4 flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={approved}
                          disabled={busy}
                          onChange={(e) => setApproved(e.target.checked)}
                        />
                        <span>
                          These accounts belong to the same person. Keep{" "}
                          <strong className="break-all">
                            {customer.email}
                          </strong>{" "}
                          and merge the selected duplicate.
                        </span>
                      </label>
                      <button
                        className="app-button primary mt-4"
                        disabled={busy || !approved}
                        onClick={() => void run("apply")}
                      >
                        {busy ? (
                          <LoaderCircle size={15} className="animate-spin" />
                        ) : (
                          <GitMerge size={15} />
                        )}{" "}
                        Confirm merge
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          {message && (
            <p role="status" className="mt-3 text-sm">
              {message}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mail, LoaderCircle, Pause, RefreshCw } from "lucide-react";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
type Status = {
  installed: boolean;
  ready: boolean;
  enabled: boolean;
  cronConfigured: boolean;
  mailConfigured: boolean;
  dailyLimit?: number;
  audienceLimit?: number | null;
  frozen?: boolean;
  pausedUntil?: string | null;
  paused?: boolean;
  lastError?: string | null;
  counts: null | {
    queued: number;
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    activated: number;
    skipped: number;
    held: number;
    used_today: number;
  };
  rows: {
    customer_id: string;
    name: string;
    email: string;
    invite_state: string;
    invite_reason: string | null;
    email_state: string | null;
    delivered_at: string | null;
    opened_at: string | null;
    clicked_at: string | null;
  }[];
};
type Preview = {
  ready: boolean;
  eligible: number;
  totalEligible?: number;
  customers: { name: string; email: string }[];
  email?: { subject: string; html: string; text: string };
};
const result = <T,>(r: Record<string, unknown>) => r.result as T;
export function RolloutInvitations({
  post,
  ownerAccess,
}: {
  post: Post;
  ownerAccess: boolean;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [preview, setPreview] = useState<Preview | null>(null),
    [daily, setDaily] = useState("50"),
    [limit, setLimit] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [sending, setSending] = useState(false);
  const lock = useRef(false),
    stop = useRef(false);
  useEffect(() => {
    const c = new AbortController();
    post({ op: "invitation_status" }, c.signal)
      .then((r) => {
        if (!c.signal.aborted) {
          const s = result<Status>(r);
          setStatus(s);
          if (s.dailyLimit) setDaily(String(s.dailyLimit));
          if (s.audienceLimit) setLimit(String(s.audienceLimit));
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      });
    return () => {
      c.abort();
      stop.current = true;
    };
  }, [post]);
  const input = () => ({
    dailyLimit: Number(daily),
    audienceLimit: limit ? Number(limit) : null,
  });
  const valid =
    Number.isInteger(Number(daily)) &&
    Number(daily) >= 1 &&
    Number(daily) <= 1000 &&
    (!limit ||
      (Number.isInteger(Number(limit)) &&
        Number(limit) >= 1 &&
        Number(limit) <= 10000));
  const sameConfig =
    !!status &&
    Number(daily) === status.dailyLimit &&
    (limit ? Number(limit) : null) === (status.audienceLimit ?? null);
  async function check() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      setPreview(
        result<Preview>(
          await post({ op: "invitation_preview", input: input() }),
        ),
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Preview could not load.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function refresh() {
    const s = result<Status>(await post({ op: "invitation_status" }));
    setStatus(s);
    return s;
  }
  async function start() {
    if (lock.current) return;
    lock.current = true;
    stop.current = false;
    setBusy(true);
    setSending(true);
    setMessage("");
    try {
      setStatus(
        result<Status>(
          await post({
            op: "invitation_enable",
            input: input(),
            confirm: true,
          }),
        ),
      );
      let more = true;
      while (more && !stop.current) {
        const r = await post({ op: "invitation_process" });
        const s = result<Status & { more: boolean; processed: number }>(r);
        if (s.counts) setStatus(s);
        more = !!s.more;
        setMessage(
          `${s.counts?.sent || 0} invitations accepted by the email provider. Delivery and account setup are tracked separately.`,
        );
      }
      await refresh();
      setPreview(null);
      if (!stop.current)
        setMessage(
          "Automatic invitations are enabled. Remaining work follows the daily limit and scheduled checks.",
        );
    } catch (e) {
      setMessage(
        e instanceof Error
          ? `${e.message} Saved invitation references are preserved.`
          : "Processing paused; saved invitations are preserved.",
      );
      await refresh().catch(() => {});
    } finally {
      lock.current = false;
      setBusy(false);
      setSending(false);
    }
  }
  async function pause() {
    stop.current = true;
    try {
      setStatus(result<Status>(await post({ op: "invitation_pause" })));
      setMessage(
        "Automation paused. An invitation already in flight may finish.",
      );
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Pause could not be confirmed.",
      );
    }
  }
  return (
    <details className="app-panel" id="automatic-invitations">
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <Mail size={18} />
        Automatic invitation emails
        <span className="ml-auto text-xs text-muted-text">
          {status?.enabled ? (status.paused ? "Paused" : "Enabled") : "Off"}
        </span>
      </summary>
      <section className="mt-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2">
              <Mail size={19} />
              Invitation emails
            </h2>
            <p className="mt-1 text-sm text-muted-text">
              Invite imported retail customers automatically; welcome emails
              follow account setup.
            </p>
          </div>
          <button
            className="app-button"
            disabled={busy}
            onClick={() => void refresh().catch((e) => setMessage(e.message))}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        <p className="text-sm">
          Uses the approved GYVFT invitation, respects Aarla email preferences,
          and skips business holds, blocked addresses, existing invitations and
          accounts already set up.
        </p>
        {status && !status.ready && (
          <p className="text-sm text-muted-text">
            Complete the Aarla contact import and onboarding tracking setup
            first.
          </p>
        )}
        {status?.counts && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Queued", status.counts.queued],
              ["Invitations sent", status.counts.sent],
              ["Delivery confirmed", status.counts.delivered],
              ["Account set up", status.counts.activated],
            ].map(([label, value]) => (
              <div className="rounded-lg bg-olive/10 p-3" key={label}>
                <p
                  className="text-xs text-muted-text"
                  title={
                    label === "Invitations sent"
                      ? "Accepted by the email provider; customer delivery is tracked separately."
                      : undefined
                  }
                >
                  {label}
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  {value}
                </p>
              </div>
            ))}
          </div>
        )}
        {ownerAccess && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">
              Invitations per day
              <input
                className="app-input w-36"
                type="number"
                min="1"
                max="1000"
                value={daily}
                disabled={busy}
                onChange={(e) => {
                  setDaily(e.target.value);
                  setPreview(null);
                }}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Audience size (total)
              <input
                className="app-input w-44"
                type="number"
                min="1"
                max="10000"
                placeholder="All eligible customers"
                value={limit}
                disabled={busy}
                onChange={(e) => {
                  setLimit(e.target.value);
                  setPreview(null);
                }}
              />
            </label>
            <button
              className="app-button"
              disabled={busy || !valid || !status?.ready}
              onClick={() => void check()}
            >
              {busy && !sending ? (
                <LoaderCircle className="animate-spin" size={15} />
              ) : (
                <Mail size={15} />
              )}
              Preview invitations
            </button>
            {status?.enabled && (
              <button className="app-button" onClick={() => void pause()}>
                <Pause size={15} />
                Pause automation
              </button>
            )}
          </div>
        )}
        {preview && (
          <div className="rounded-lg border border-line p-4 space-y-3">
            <p className="font-medium">
              {preview.eligible} eligible customers · up to {daily} invitations
              per day
            </p>
            {!!preview.customers.length && (
              <details>
                <summary className="cursor-pointer text-sm">
                  View the first {preview.customers.length} recipients
                </summary>
                <ul className="mt-2 space-y-1 text-sm">
                  {preview.customers.map((c) => (
                    <li key={c.email}>
                      {c.name} · {c.email}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {preview.email && (
              <details>
                <summary className="cursor-pointer text-sm">
                  Review invitation email
                </summary>
                <p className="my-2 text-sm font-medium">
                  {preview.email.subject}
                </p>
                <iframe
                  className="h-96 w-full rounded border"
                  title="Invitation email preview"
                  sandbox=""
                  srcDoc={preview.email.html}
                />
              </details>
            )}
            {ownerAccess && (
              <button
                className="app-button app-button-primary"
                disabled={
                  busy ||
                  !valid ||
                  !status?.cronConfigured ||
                  !status?.mailConfigured
                }
                onClick={() => void start()}
              >
                {sending ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Mail size={15} />
                )}
                Enable & send invitations
              </button>
            )}
          </div>
        )}
        {ownerAccess && status?.frozen && !preview && sameConfig && (
          <button
            className="app-button"
            disabled={busy || !status.cronConfigured || !status.mailConfigured}
            onClick={() => void start()}
          >
            {sending ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <Mail size={15} />
            )}
            Resume automatic invitations
          </button>
        )}
        {status && (!status.cronConfigured || !status.mailConfigured) && (
          <p className="text-sm text-red-700">
            {!status.mailConfigured ? "Email sending is not connected. " : ""}
            {!status.cronConfigured
              ? "The hosting cron setting is still needed for automatic daily runs."
              : ""}
          </p>
        )}
        {status?.enabled && status.counts && (
          <p className="text-xs text-muted-text">
            Today: {status.counts.used_today} / {status.dailyLimit} recipients.
            Automatic checks at 09:50 and 15:50 IST.
          </p>
        )}
        {status?.lastError && (
          <p className="text-sm text-red-700">{status.lastError}</p>
        )}
        <p role="status" aria-live="polite" className="text-sm">
          {message}
        </p>
        {status?.counts && (
          <p className="text-xs text-muted-text">
            {status.counts.opened} opens reported · {status.counts.clicked}{" "}
            clicks reported · {status.counts.skipped} skipped ·{" "}
            {status.counts.held} need attention. Opens and clicks can include
            automated scans.
          </p>
        )}
        {!!status?.rows.length && (
          <details>
            <summary className="cursor-pointer text-sm">
              Recent invitations & exceptions
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-text">
                    <th className="p-2">Customer</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {status.rows.map((r) => (
                    <tr className="border-b align-top" key={r.customer_id}>
                      <td className="p-2">
                        {r.name}
                        <small className="block text-muted-text">
                          {r.email}
                        </small>
                      </td>
                      <td className="p-2">
                        {r.email_state === "sent"
                          ? r.delivered_at
                            ? "Delivery confirmed"
                            : "Accepted by provider"
                          : r.invite_state}
                      </td>
                      <td className="p-2 text-xs">{r.invite_reason || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        <Link
          className="inline-block text-sm underline underline-offset-4"
          href="/operations/analytics"
        >
          View onboarding & conversion tracking
        </Link>
      </section>
    </details>
  );
}

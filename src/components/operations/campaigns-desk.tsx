"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  LoaderCircle,
  Plus,
  RefreshCw,
} from "lucide-react";
import { newYearCampaign, type CampaignInput } from "@/lib/campaigns/model";
type Post = (
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
type Campaign = {
  due: boolean;
  id: string;
  name: string;
  subject: string;
  message: string;
  points: number;
  scheduled_at: string;
  audience_cutoff: string;
  state: string;
  accounts: number;
  credited: number;
  awaiting_connection: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  used_points: number;
  attention: number;
  mail_issues: number;
};
type Recipient = {
  expired: boolean;
  id: string;
  recipient: string;
  points: number;
  credited_at: string | null;
  skipped_at: string | null;
  expires_at: string;
  accepted_at: string | null;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  bounced_at: string | null;
  failed_at: string | null;
  suppressed_at: string | null;
  mail_state: string | null;
  error_code: string | null;
  used_points: number;
};
type Report = {
  installed: boolean;
  campaigns: Campaign[];
  selected?: string | null;
  recipients: Recipient[];
  hasNext?: boolean;
  mailConfigured?: boolean;
  cronConfigured?: boolean;
};
const date = (v: string) =>
  new Date(v).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const local = (v: string) =>
  new Date(new Date(v).getTime() + 19800000).toISOString().slice(0, 16);
const iso = (v: string) => new Date(v + ":00+05:30").toISOString();
export function CampaignsDesk({ post }: { post: Post }) {
  const [data, setData] = useState<Report | null>(null),
    [input, setInput] = useState<CampaignInput>({ ...newYearCampaign }),
    [selected, setSelected] = useState<string | undefined>(),
    [page, setPage] = useState(0),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [setupConsent, setSetupConsent] = useState(false),
    [approved, setApproved] = useState(false),
    [showForm, setShowForm] = useState(false),
    [preview, setPreview] = useState<{
      accounts: number;
      totalPoints: number;
      email: { html: string };
    } | null>(null);
  const lock = useRef(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const r = await post(
        { op: "status", ...(selected ? { id: selected } : {}), page },
        signal,
      );
      if (!signal?.aborted) setData(r.result as Report);
    },
    [post, selected, page],
  );
  useEffect(() => {
    const c = new AbortController();
    post(
      { op: "status", ...(selected ? { id: selected } : {}), page },
      c.signal,
    )
      .then((r) => {
        if (!c.signal.aborted) setData(r.result as Report);
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      });
    return () => c.abort();
  }, [post, selected, page]);
  async function action(op: string, extra: Record<string, unknown> = {}) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const r = await post({ op, ...extra });
      if (op === "preview") setPreview(r.result as typeof preview);
      else {
        await load();
        setMessage(
          op === "setup"
            ? "Campaigns enabled. No mail sent or points credited."
            : op === "schedule"
              ? "Campaign scheduled. The audience will be counted at its cutoff."
              : op === "cancel"
                ? "Campaign cancelled before starting."
                : "Recovery completed. Check the updated results.",
        );
        if (op === "schedule") {
          setShowForm(false);
          setPreview(null);
          setApproved(false);
        }
      }
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "Could not confirm. Refresh before retrying.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function change(next: Partial<CampaignInput>) {
    setInput((p) => ({ ...p, ...next }));
    setPreview(null);
    setApproved(false);
  }
  const campaign = data?.campaigns.find(
    (c) => c.id === (selected || data.selected),
  );
  const isNewYearScheduled = data?.campaigns.some(
    (c) => c.id === newYearCampaign.id,
  );
  return (
    <div className="app-stack">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl">Campaigns</h1>
          <p className="app-muted mt-1">
            A thoughtful message. A reward. See what happens next.
          </p>
        </div>
        <div className="app-actions">
          <button
            className="app-button quiet"
            disabled={busy}
            onClick={() => void load().catch((e) => setMessage(e.message))}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          {data?.installed && (
            <button
              className="app-button"
              disabled={busy}
              onClick={() => {
                setInput(
                  isNewYearScheduled
                    ? {
                        ...newYearCampaign,
                        id: crypto.randomUUID(),
                        name: "",
                        subject: "",
                        message: "",
                      }
                    : { ...newYearCampaign },
                );
                setShowForm(true);
                setPreview(null);
                setApproved(false);
              }}
            >
              <Plus size={16} />{" "}
              {isNewYearScheduled ? "New campaign" : "Prepare New Year"}
            </button>
          )}
        </div>
      </header>
      {message && (
        <p role="status" className="app-notice">
          {message}
        </p>
      )}
      {!data && <p className="app-muted">Loading campaigns…</p>}
      {data && !data.installed && (
        <section className="ops-panel">
          <h2 className="font-serif text-xl">Enable campaigns</h2>
          <p className="app-muted mt-2">
            Adds private campaign, audience and delivery records. Existing
            accounts, gifts and points are preserved. This step sends nothing
            and awards no points.
          </p>
          <label className="mt-4 flex items-start gap-2">
            <input
              type="checkbox"
              checked={setupConsent}
              onChange={(e) => setSetupConsent(e.target.checked)}
              disabled={busy}
            />{" "}
            I approve adding campaign storage.
          </label>
          <button
            className="app-button primary mt-4"
            disabled={!setupConsent || busy}
            onClick={() => void action("setup", { confirm: true })}
          >
            {busy ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <Check size={15} />
            )}{" "}
            Enable campaigns
          </button>
        </section>
      )}
      {data?.installed && (!data.mailConfigured || !data.cronConfigured) && (
        <p className="app-notice">
          {!data.mailConfigured ? "Email sending is not configured. " : ""}
          {!data.cronConfigured
            ? "Scheduled processing is not configured. "
            : ""}
          Finish the existing email/cron connection before scheduling.
        </p>
      )}
      {data?.installed && !data.campaigns.length && !showForm && (
        <section className="ops-panel">
          <h2 className="font-serif text-xl">New Year, a little thank-you</h2>
          <p className="mt-2">
            Happy New Year and 50 points for every active account created before
            1 January 2027. Sending begins at 9:05 am IST.
          </p>
          <p className="app-muted mt-2">
            Sample accounts are excluded. Bonuses for accounts without connected
            rewards stay available to claim for 365 days.
          </p>
          <button
            className="app-button primary mt-4"
            onClick={() => setShowForm(true)}
          >
            <CalendarDays size={16} /> Review New Year campaign
          </button>
        </section>
      )}
      {showForm && (
        <section className="ops-panel">
          <h2 className="font-serif text-xl">Prepare your campaign</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="app-label">
              Campaign name
              <input
                className="app-input"
                maxLength={100}
                value={input.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label className="app-label">
              Bonus points per account
              <input
                className="app-input"
                type="number"
                min={1}
                max={1000}
                value={input.points}
                onChange={(e) => change({ points: Number(e.target.value) })}
              />
            </label>
            <label className="app-label">
              Accounts created before · IST
              <input
                className="app-input"
                type="datetime-local"
                value={local(input.audienceCutoff)}
                onChange={(e) => {
                  if (e.target.value)
                    change({ audienceCutoff: iso(e.target.value) });
                }}
              />
            </label>
            <label className="app-label">
              Send on · IST
              <input
                className="app-input"
                type="datetime-local"
                value={local(input.scheduledAt)}
                onChange={(e) => {
                  if (e.target.value)
                    change({ scheduledAt: iso(e.target.value) });
                }}
              />
            </label>
            <label className="app-label md:col-span-2">
              Email subject
              <input
                className="app-input"
                maxLength={150}
                value={input.subject}
                onChange={(e) => change({ subject: e.target.value })}
              />
            </label>
            <label className="app-label md:col-span-2">
              Message
              <textarea
                className="app-input"
                rows={4}
                maxLength={2000}
                value={input.message}
                onChange={(e) => change({ message: e.target.value })}
              />
            </label>
          </div>
          <p className="app-muted mt-3 text-sm">
            All active accounts at the cutoff, including prepared accounts.
            Excludes samples. Daily processing runs at 9:05 and 9:20 am IST;
            sending begins on the next pass after your chosen time. Points
            expire 365 days after the campaign date. Existing redemption rules
            apply.
          </p>
          <div className="app-actions mt-4">
            <button
              className="app-button"
              disabled={busy}
              onClick={() => void action("preview", { input })}
            >
              Preview audience & email
            </button>
            <button
              className="app-button quiet"
              disabled={busy}
              onClick={() => setShowForm(false)}
            >
              Close
            </button>
          </div>
          {preview && (
            <div className="mt-5 border-t border-border pt-4">
              <p>
                <strong>
                  {preview.accounts} accounts today ·{" "}
                  {preview.totalPoints.toLocaleString("en-IN")} points
                </strong>{" "}
                (₹{preview.totalPoints.toLocaleString("en-IN")} maximum face
                value). The audience can grow until the cutoff.
              </p>
              <iframe
                title="Campaign email preview"
                className="mt-4 h-[580px] w-full rounded-lg border border-border"
                sandbox="allow-same-origin"
                srcDoc={preview.email.html.replace(
                  /https?:\/\/[^/"\s]+(\/images\/brand\/(?:gyvft|aarla)-logo\.png)/g,
                  "$1",
                )}
              />
              <label className="mt-4 flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => setApproved(e.target.checked)}
                  disabled={busy}
                />{" "}
                Schedule this message and {input.points} points once per
                eligible account, including accounts added before the cutoff.
              </label>
              <button
                className="app-button primary mt-4"
                disabled={
                  busy ||
                  !approved ||
                  !data?.mailConfigured ||
                  !data?.cronConfigured
                }
                onClick={() =>
                  void action("schedule", { input, confirm: true })
                }
              >
                <CalendarDays size={15} /> Schedule campaign
              </button>
            </div>
          )}
        </section>
      )}
      {!!data?.campaigns.length && (
        <section className="ops-panel">
          <div className="flex flex-wrap gap-2">
            {data.campaigns.map((c) => (
              <button
                key={c.id}
                className={`app-button ${campaign?.id === c.id ? "" : "quiet"}`}
                aria-pressed={campaign?.id === c.id}
                onClick={() => {
                  setSelected(c.id);
                  setPage(0);
                }}
              >
                {c.name}
              </button>
            ))}
          </div>
          {campaign && (
            <>
              <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-serif text-2xl">{campaign.name}</h2>
                  <p className="app-muted mt-1">
                    {date(campaign.scheduled_at)} IST · {campaign.points} points
                    each · {campaign.state}
                  </p>
                </div>
                <div className="app-actions">
                  {campaign.state === "scheduled" && (
                    <button
                      className="app-button quiet"
                      disabled={busy}
                      onClick={() =>
                        void action("cancel", {
                          id: campaign.id,
                          confirm: true,
                        })
                      }
                    >
                      Cancel before it starts
                    </button>
                  )}
                  {campaign.state !== "cancelled" &&
                    (campaign.state !== "scheduled" || campaign.due) && (
                      <button
                        className="app-button quiet"
                        disabled={busy}
                        onClick={() =>
                          void action("recover", { confirm: true })
                        }
                      >
                        Process pending
                      </button>
                    )}
                </div>
              </div>
              {campaign.state === "scheduled" && (
                <p className="app-muted mt-4">
                  Scheduled. The audience will be finalised when this campaign
                  starts; the figures below track the actual run.
                </p>
              )}
              <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  ["Accounts", campaign.accounts],
                  ["Credited", campaign.credited],
                  ["Bonus pending", campaign.awaiting_connection],
                  ["Emails sent", campaign.sent],
                  ["Delivered", campaign.delivered],
                  ["Open reported", campaign.opened],
                  ["Click reported", campaign.clicked],
                  ["Bonus points used", campaign.used_points],
                ].map(([label, value]) => (
                  <div className="rounded-lg bg-olive/10 p-3" key={label}>
                    <p className="app-muted text-xs">{label}</p>
                    <p className="mt-1 text-2xl tabular-nums">
                      {campaign.state === "scheduled" ? "—" : value}
                    </p>
                  </div>
                ))}
              </div>
              {!!(campaign.attention || campaign.mail_issues) && (
                <p className="app-notice mt-4">
                  {campaign.attention} email batches need attention ·{" "}
                  {campaign.mail_issues} delivery issues. Use Process pending
                  for an unchanged retry within 23 hours of its first attempt.
                  Held batches need review and will not be sent automatically.
                </p>
              )}
              <p className="app-muted mt-3 text-xs">
                Sent means accepted by the provider. Opens and clicks may
                include privacy proxies or automated scans. Points used are
                drawn from this campaign’s bonus lots; they don’t prove the
                email caused a purchase.
              </p>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-text">
                      <th className="p-2">Customer</th>
                      <th className="p-2">Bonus</th>
                      <th className="p-2">Email</th>
                      <th className="p-2">Used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recipients.map((r) => (
                      <tr key={r.id} className="border-b border-border">
                        <td className="p-2">{r.recipient}</td>
                        <td className="p-2">
                          {r.skipped_at
                            ? "Skipped"
                            : r.credited_at
                              ? `${r.points} credited`
                              : r.expired
                                ? "Expired"
                                : `${r.points} pending claim`}
                        </td>
                        <td className="p-2" title={r.error_code || undefined}>
                          {r.bounced_at
                            ? "Bounced"
                            : r.suppressed_at
                              ? "Suppressed"
                              : r.failed_at
                                ? "Delivery failed"
                                : r.clicked_at
                                  ? "Click reported"
                                  : r.opened_at
                                    ? "Open reported"
                                    : r.delivered_at
                                      ? "Delivered"
                                      : r.accepted_at
                                        ? "Sent"
                                        : r.mail_state === "held"
                                          ? "Needs review"
                                          : r.mail_state === "failed"
                                            ? "Retry pending"
                                            : "Queued"}
                        </td>
                        <td className="p-2 tabular-nums">{r.used_points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="app-actions mt-3">
                <button
                  className="app-button quiet"
                  disabled={!page || busy}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span className="app-muted text-sm">Page {page + 1}</span>
                <button
                  className="app-button quiet"
                  disabled={!data.hasNext || busy}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

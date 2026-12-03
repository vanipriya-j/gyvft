"use client";
import { useEffect, useId, useState } from "react";
import {
  onboardingTiles,
  type OnboardingFilter,
} from "@/lib/customer/onboarding-filters";
import { LoaderCircle, RefreshCw } from "lucide-react";
import type {
  OnboardingReport,
  MailSummary,
} from "@/lib/customer/onboarding-report";
type Post = (
  body: Record<string, unknown>,
  candidate?: string,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
function mailStatus(m: MailSummary) {
  if (m.complainedAt) return "Complaint";
  if (m.suppressedAt) return "Suppressed";
  if (m.bouncedAt) return "Bounced";
  if (m.clickedAt) return "Click reported";
  if (m.openedAt) return "Open reported";
  if (m.deliveredAt) return "Delivered";
  if (m.failedAt) return "Provider delivery failed";
  if (m.acceptedAt) return "Accepted by provider";
  return m.state === "failed"
    ? "Retry pending"
    : m.state === "sending"
      ? "Sending"
      : "Queued";
}
export function OnboardingTracker({
  post,
  refreshVersion = 0,
}: {
  post: Post;
  refreshVersion?: number;
}) {
  const [days, setDays] = useState(30),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [revision, setRevision] = useState(0),
    [recovering, setRecovering] = useState(false),
    [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<OnboardingFilter>("all");
  const tableId = useId();
  const [result, setResult] = useState<{
    key: string;
    data?: OnboardingReport;
    error?: string;
  }>({ key: "" });
  const key = `${days}:${search}:${page}:${filter}:${revision}:${refreshVersion}`;
  const loading = result.key !== key,
    data = result.data;
  useEffect(() => {
    const controller = new AbortController();
    post(
      { op: "onboarding_report", days, query: search, page, filter },
      undefined,
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted)
          setResult({ key, data: r.report as OnboardingReport });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            error:
              e instanceof Error
                ? e.message
                : "Onboarding records could not load.",
          });
      });
    return () => controller.abort();
  }, [post, key, days, search, page, filter]);
  async function recover() {
    setRecovering(true);
    setNotice("");
    try {
      const r = await post({ op: "recover_welcome_emails" });
      setNotice(String(r.message));
      setRevision((v) => v + 1);
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Recovery could not be confirmed.",
      );
    } finally {
      setRecovering(false);
    }
  }
  return (
    <section
      className="app-panel my-6 min-w-0"
      aria-label="Invitations and onboarding"
      aria-busy={loading}
    >
      <h2 className="font-serif text-2xl">Invitations & onboarding</h2>
      <p className="mt-2 text-sm text-muted-text">
        See whether an invitation reached someone, whether they set up their
        account, and what they did next.
      </p>
      <div className="my-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Cohort
          <select
            className="app-select mt-1"
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setPage(0);
            }}
          >
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={0}>All time</option>
          </select>
        </label>
        <button
          className="app-button"
          disabled={loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          <RefreshCw size={16} /> Refresh onboarding
        </button>
      </div>
      {loading && !data ? (
        <p role="status" className="flex items-center gap-2">
          <LoaderCircle size={16} className="animate-spin" />
          Loading onboarding…
        </p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : data && !data.installed ? (
        <p>
          Welcome emails and tracking need one approved update.{" "}
          <a className="underline" href="/operations/settings#email-reports">
            Review and activate onboarding
          </a>
          .
        </p>
      ) : data?.installed ? (
        <>
          {!data.webhookConfigured && (
            <p className="app-soft mb-4">
              Account progress and open/click estimates are available for new
              emails. Connect delivery and bounce reports in Operations.{" "}
              <a
                className="underline"
                href="/operations/settings#email-reports"
              >
                Manage email reporting
              </a>
            </p>
          )}
          <p className="text-xs text-muted-text">
            Invitation counts below refer to the same cohort and count customers
            once. Opens and clicks are estimates: privacy tools and automated
            scanners can affect them. Setup and sign-in are recorded by GYVFT.
            Tracking starts after activation; old delivery events are not
            reconstructed.
          </p>
          <div className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {onboardingTiles.map(({ filter: stage, total, label }) => (
              <button
                type="button"
                className="app-soft onboarding-tile"
                key={stage}
                aria-label={label}
                title={
                  stage === "invited"
                    ? "Customers whose invitation was accepted for sending by the email provider. Account setup is reported separately."
                    : label
                }
                aria-pressed={filter === stage}
                aria-controls={tableId}
                onClick={() => {
                  setFilter((current) => (current === stage ? "all" : stage));
                  setPage(0);
                }}
              >
                <span className="block text-xs text-muted-text">{label}</span>
                <span className="mt-1 block text-2xl">
                  {data.totals![total]}
                </span>
              </button>
            ))}
          </div>
          <p className="mb-4 text-sm">
            {data.totals!.bounced} invitation delivery problems ·{" "}
            {data.totals!.selfSignup} direct sign-ups (shown separately from the
            invitation funnel).
          </p>
          <form
            className="mb-4 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(query.trim());
              setPage(0);
              setRevision((v) => v + 1);
            }}
          >
            <label className="text-sm">
              Find invited customer
              <input
                className="app-input mt-1"
                value={query}
                maxLength={120}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name or email"
              />
            </label>
            <button className="app-button primary">Find customer</button>
          </form>
          <p className="mb-2 text-xs text-muted-text" role="status">
            {loading
              ? "Loading matching customers…"
              : filter === "all"
                ? "Showing all accounts"
                : `Showing: ${onboardingTiles.find((tile) => tile.filter === filter)?.label}`}
          </p>
          <div className="w-full overflow-x-auto">
            <table
              id={tableId}
              className="w-full text-left text-sm"
              aria-busy={loading}
            >
              <caption className="sr-only">
                Customer invitation and activation progress
              </caption>
              <thead>
                <tr>
                  {[
                    "Customer",
                    "Where they are",
                    "Set up",
                    "First sign-in",
                    "First next step",
                    "Emails",
                  ].map((s) => (
                    <th
                      className="whitespace-nowrap border-b border-border p-3 font-medium"
                      key={s}
                    >
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-3">
                      Loading matching customers…
                    </td>
                  </tr>
                ) : !data.rows.length ? (
                  <tr>
                    <td colSpan={6} className="p-3">
                      No matching customers.
                    </td>
                  </tr>
                ) : (
                  data.rows.map((r) => {
                    const messages = r.messages;
                    const clicked = messages.some(
                      (m) => m.kind === "invitation" && m.clickedAt,
                    );
                    const stage = r.firstActionAt
                      ? "Started using GYVFT"
                      : r.firstLoginAt
                        ? "Signed in · no next step yet"
                        : r.readyAt
                          ? "Set up · awaiting first sign-in"
                          : r.deliveryProblem
                            ? "Invitation delivery needs attention"
                            : clicked
                              ? "Click reported · setup pending"
                              : r.invited
                                ? "Invited · setup pending"
                                : r.invitationFailed
                                  ? "Invitation send needs retry"
                                  : "Ready to invite";
                    return (
                      <tr key={r.id}>
                        <th className="min-w-48 border-b border-border p-3 font-normal">
                          <span className="font-medium">
                            {r.name || r.email}
                          </span>
                          <span className="block break-all text-xs text-muted-text">
                            {r.email}
                          </span>
                        </th>
                        <td className="min-w-52 border-b border-border p-3">
                          {stage}
                        </td>
                        <td className="whitespace-nowrap border-b border-border p-3">
                          {date(r.readyAt)}
                        </td>
                        <td className="whitespace-nowrap border-b border-border p-3">
                          {date(r.firstLoginAt)}
                        </td>
                        <td className="min-w-40 border-b border-border p-3">
                          {r.firstAction || "—"}
                          <span className="block text-xs text-muted-text">
                            {date(r.firstActionAt)}
                          </span>
                        </td>
                        <td className="min-w-64 border-b border-border p-3">
                          <details>
                            <summary className="min-h-11 cursor-pointer py-3">
                              {messages.length} emails · view status
                            </summary>
                            {messages.map((m) => (
                              <div
                                className="border-t border-border py-3"
                                key={m.id}
                              >
                                <p className="font-medium">
                                  {m.kind === "invitation"
                                    ? "Account invitation"
                                    : m.kind === "aarla-welcome"
                                      ? "Aarla Rewards welcome"
                                      : "GYVFT welcome"}
                                </p>
                                {m.recipient && m.recipient !== r.email && (
                                  <p className="break-all text-xs text-muted-text">
                                    Sent to {m.recipient}
                                  </p>
                                )}
                                <p>{mailStatus(m)}</p>
                                <p className="text-xs text-muted-text">
                                  Accepted {date(m.acceptedAt)} · Delivered{" "}
                                  {date(m.deliveredAt)}
                                  <br />
                                  Opened {date(m.openedAt)} · Clicked{" "}
                                  {date(m.clickedAt)}
                                </p>
                              </div>
                            ))}
                          </details>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {!data.rows.length && (
            <p className="py-4">No onboarding records match this search.</p>
          )}
          <div className="app-actions mt-4">
            <button
              className="app-button"
              disabled={loading || !page}
              onClick={() => setPage((v) => v - 1)}
            >
              Previous customers
            </button>
            <span>Page {page + 1}</span>
            <button
              className="app-button"
              disabled={loading || !data.hasMore}
              onClick={() => setPage((v) => v + 1)}
            >
              Next customers
            </button>
          </div>
          <details className="mt-5">
            <summary className="min-h-11 cursor-pointer py-3">
              Welcome email recovery
            </summary>
            <p className="mb-3 text-sm text-muted-text">
              Retry due welcome emails in a small batch. This does not send
              invitations or repeat confirmed sends. Uncertain attempts older
              than the provider’s deduplication window need manual review.
            </p>
            <button
              className="app-button"
              disabled={recovering}
              onClick={() => void recover()}
            >
              {recovering ? "Recovering…" : "Retry due welcome emails"}
            </button>
            <p role="status" className="mt-2 text-sm">
              {notice}
            </p>
          </details>
        </>
      ) : null}
    </section>
  );
}

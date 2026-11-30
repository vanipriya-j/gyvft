"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { EmailReportSettingsStatus } from "@/lib/customer/email-report-settings";
import { emailReportsFile } from "@/lib/database/email-reports-activation";
import { onboardingFile } from "@/lib/database/onboarding-activation";
type Post = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
export function EmailReportsSettings({ post }: { post: Post }) {
  const [data, setData] = useState<EmailReportSettingsStatus | null>(null),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [key, setKey] = useState(""),
    [approved, setApproved] = useState(false),
    [needKey, setNeedKey] = useState(false);
  const lock = useRef(false),
    requestId = useRef("");
  useEffect(() => {
    let active = true;
    post({ op: "email_reports_status" })
      .then((r) => {
        if (active) setData(r.settings as EmailReportSettingsStatus);
      })
      .catch((e) => {
        if (active)
          setMessage(
            e instanceof Error
              ? e.message
              : "Email report settings could not load.",
          );
      });
    return () => {
      active = false;
    };
  }, [post]);
  const needsStorage =
    !!data && (!data.storageInstalled || !data.onboardingInstalled);
  async function run(action: "connect" | "check" | "status") {
    if (lock.current) return;
    lock.current = true;
    setBusy(action);
    setMessage("");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const r = await post(
        action === "connect"
          ? {
              op: "email_reports_connect",
              request_id: requestId.current,
              expected_version: data?.version || 0,
              approve_storage: needsStorage && approved,
              ...(key.trim() ? { api_key: key.trim() } : {}),
            }
          : {
              op:
                action === "check"
                  ? "email_reports_check"
                  : "email_reports_status",
            },
      );
      setData(r.settings as EmailReportSettingsStatus);
      setMessage(String(r.message || "Email reporting status loaded."));
      if (action === "connect") {
        setKey("");
        setApproved(false);
        requestId.current = "";
        setNeedKey(false);
      }
    } catch (e) {
      const text =
        e instanceof Error
          ? e.message
          : "Email reporting could not connect. Check again before retrying.";
      setMessage(text);
      if (text.toLowerCase().includes("key")) setNeedKey(true);
      try {
        const r = await post({ op: "email_reports_status" });
        setData(r.settings as EmailReportSettingsStatus);
      } catch {
        /* Keep the original safe error. */
      }
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  return (
    <section
      id="email-reports"
      className="app-panel mb-4 scroll-mt-24"
      aria-label="Email reporting connection"
      aria-busy={!!busy}
    >
      <h2 className="font-serif text-2xl">Email reporting</h2>
      <p className="mt-2 text-sm text-muted-text">
        Connect delivery and bounce reports here. GYVFT handles open and click
        estimates through its own email links.
      </p>
      {!data && !message && (
        <p role="status" className="mt-3">
          Loading email reporting…
        </p>
      )}
      {data && (
        <>
          <dl className="my-4 divide-y divide-border text-sm">
            <div className="flex flex-wrap justify-between gap-2 py-3">
              <dt>Delivery & bounce reports</dt>
              <dd className="font-medium">
                {data.connected ? "Connected" : "Awaiting connection"}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2 py-3">
              <dt>Open & click estimates</dt>
              <dd>
                {data.openClickAvailable
                  ? "Active for new GYVFT emails"
                  : "Ready after onboarding is enabled"}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2 py-3">
              <dt>Last delivery report</dt>
              <dd>
                {data.lastEvent
                  ? new Date(data.lastEvent).toLocaleString("en-IN")
                  : "None yet"}
              </dd>
            </div>
          </dl>
          {!data.readable && (
            <p className="app-soft mb-3 text-sm">
              The saved connection needs repair. Add your email management key
              below and reconnect.
            </p>
          )}
          <details
            className="mb-4"
            open={
              needKey || !data.credentialAvailable || !data.readable
                ? true
                : undefined
            }
          >
            <summary className="min-h-11 cursor-pointer py-3 text-sm">
              Use a different email management key
            </summary>
            <label className="block text-sm">
              Resend key · Full access
              <input
                className="app-input mt-2 w-full"
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                maxLength={512}
                placeholder="re_…"
              />
            </label>
            <p className="mt-2 text-xs text-muted-text">
              Normally we use your existing email account. If its key only
              allows sending, enter a Full access key here once. GYVFT stores it
              encrypted and manages the connection.
            </p>
          </details>
          {needsStorage && (
            <div className="app-soft mb-4 text-sm">
              <p>
                Enabling reporting adds private welcome-email and connection
                storage where needed. Existing customers, passwords, gifts and
                reward balances are preserved. This step sends no customer
                email.
              </p>
              <label className="mt-3 flex min-h-11 items-start gap-3">
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={!!busy}
                  onChange={(e) => setApproved(e.target.checked)}
                  className="mt-1"
                />
                I approve adding this private email reporting storage.
              </label>
              <details className="mt-2">
                <summary className="cursor-pointer py-2">
                  Review the storage updates
                </summary>
                {[onboardingFile, emailReportsFile].map((file) => (
                  <a
                    className="block break-all py-2 underline"
                    key={file}
                    target="_blank"
                    rel="noopener noreferrer"
                    href={`https://github.com/vanipriya-j/gyvft/blob/main/supabase/migrations/${file}`}
                  >
                    {file}
                  </a>
                ))}
              </details>
            </div>
          )}
          <div className="app-actions">
            <button
              type="button"
              className="app-button primary"
              disabled={!!busy || data.busy || (needsStorage && !approved)}
              onClick={() => void run("connect")}
            >
              {busy === "connect" ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" />
                  Connecting…
                </>
              ) : (
                "Connect email reporting"
              )}
            </button>
            <button
              type="button"
              className="app-button"
              disabled={!!busy}
              onClick={() => void run("check")}
            >
              {busy === "check" ? "Checking…" : "Check email connection"}
            </button>
            <button
              type="button"
              className="app-button quiet"
              disabled={!!busy}
              onClick={() => void run("status")}
            >
              Refresh email status
            </button>
          </div>
          {data.busy && (
            <p className="mt-3 text-sm">
              A connection attempt is in progress. Refresh its status shortly.
            </p>
          )}
        </>
      )}
      <p role="status" className="mt-3 min-h-5 text-sm">
        {message}
      </p>
      <p className="mt-3 text-xs text-muted-text">
        Opens and clicks can include privacy tools or security scans. Completed
        setup and sign-in are stronger signals. View customer progress in
        Analytics & conversions.
      </p>
    </section>
  );
}

"use client";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import {
  onboardingFile,
  onboardingChecksum,
  onboardingPrerequisites,
} from "@/lib/database/onboarding-activation";
type Migration = { id: string; appliedAt: string | null };
export default function OnboardingSetup() {
  const [busy, setBusy] = useState(false),
    [approved, setApproved] = useState(false),
    [migrations, setMigrations] = useState<Migration[] | null>(null),
    [message, setMessage] = useState("");
  const secret = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const done = !!migrations?.find((row) => row.id === onboardingFile)
    ?.appliedAt;
  const missing = onboardingPrerequisites.filter(
    (id) => !migrations?.find((row) => row.id === id)?.appliedAt,
  );
  async function run(apply = false) {
    if (
      lock.current ||
      (apply && (!approved || !migrations || missing.length || done))
    )
      return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: secret.current?.value,
          action: apply ? "onboarding-migrate" : "onboarding-status",
          ...(apply ? { confirm: true } : {}),
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(60000),
      });
      const result = await response.json();
      if (!response.ok || !result.ok)
        throw Error(
          result.message ||
            "The update could not be confirmed. Check status before retrying.",
        );
      setMigrations(result.migrations || null);
      setMessage(
        apply
          ? result.applied?.includes(onboardingFile)
            ? "Welcome emails and tracking are active. Existing customer, gift and reward records were preserved. No emails were sent by setup."
            : "This update was already applied. Nothing was repeated."
          : "Status checked. No database changes were made.",
      );
      if (apply) {
        setApproved(false);
        if (secret.current) secret.current.value = "";
      }
    } catch (error) {
      setMigrations(null);
      setMessage(
        error instanceof Error
          ? error.message
          : "Check status before retrying.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run();
  }
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-8 md:py-12">
      <Link
        href="/operations"
        className="inline-flex min-h-11 items-center text-sm underline"
      >
        ← Operations
      </Link>
      <h1 className="mt-4 font-serif text-3xl">
        Activate welcome emails and onboarding tracking
      </h1>
      <p className="mt-3 text-muted-text">
        Send two welcome emails after account setup and show
        invitation-to-activation progress in Operations.
      </p>
      <section className="mt-6 rounded-xl border border-border bg-paper p-5">
        <h2 className="font-medium">Review before applying</h2>
        <p className="mt-3 text-sm leading-relaxed">
          This one update adds two private tables for onboarding progress and
          email delivery records. It does not update, delete or backfill any
          existing customer, password, gift or image record. It applies no other
          pending migration.
        </p>
        <a
          className="mt-3 inline-flex min-h-11 items-center text-sm underline"
          target="_blank"
          rel="noopener noreferrer"
          href={`https://github.com/vanipriya-j/gyvft/blob/main/supabase/migrations/${onboardingFile}`}
        >
          Review the exact SQL ↗
        </a>
        <p className="break-all font-mono text-xs">{onboardingFile}</p>
        <details className="mt-3 text-xs">
          <summary className="flex min-h-11 cursor-pointer items-center">
            Verified SQL checksum
          </summary>
          <p className="mt-2 break-all font-mono">
            SHA-256: {onboardingChecksum}
          </p>
        </details>
      </section>
      <form className="mt-6 space-y-4" onSubmit={check} aria-busy={busy}>
        <label className="block text-sm font-medium">
          Setup / Operations secret
          <input
            className="mt-2 min-h-11 w-full rounded-lg border border-border bg-paper px-3 py-3"
            ref={secret}
            type="password"
            minLength={11}
            maxLength={1024}
            required
            autoComplete="off"
            disabled={busy}
          />
        </label>
        <button
          className="app-button min-h-11 border border-border"
          disabled={busy}
        >
          {busy && <LoaderCircle size={16} className="animate-spin" />}Check
          status
        </button>
        {migrations && !done && missing.length > 0 && (
          <p className="text-sm">
            Earlier updates need separate review: {missing.join(", ")}. This
            page will not run them.
          </p>
        )}
        {migrations && !done && !missing.length && (
          <>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={approved}
                onChange={(event) => setApproved(event.target.checked)}
                disabled={busy}
              />
              I approve running only the Welcome emails and tracking update
              described above.
            </label>
            <button
              type="button"
              className="app-button primary min-h-11"
              disabled={busy || !approved}
              onClick={() => void run(true)}
            >
              {busy && <LoaderCircle size={16} className="animate-spin" />}Apply
              Welcome emails and tracking update
            </button>
          </>
        )}
        {done && (
          <p className="app-soft">
            Welcome emails and tracking are active.{" "}
            <Link href="/operations" className="underline">
              Return to Operations
            </Link>
            .
          </p>
        )}
        <p role="status" className="min-h-5 text-sm">
          {message}
        </p>
      </form>
      <section className="mt-6 rounded-xl border border-border bg-paper p-5">
        <h2 className="font-medium">Connect email delivery reports</h2>
        <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm">
          <li>
            In Resend → Webhooks, add{" "}
            <code className="break-all">
              https://www.gyvft.com/api/webhooks/resend
            </code>
            .
          </li>
          <li>
            Select email.sent, email.delivered, email.delivery_delayed,
            email.bounced, email.complained, email.failed, email.suppressed,
            email.opened and email.clicked.
          </li>
          <li>
            Copy that webhook’s signing secret into Vercel as{" "}
            <code>RESEND_WEBHOOK_SECRET</code> and redeploy. Keep the secret
            private.
          </li>
          <li>
            In the sending domain’s Resend settings, enable open and click
            tracking if you want those reports. Opens and clicks can include
            privacy proxies and automated scans.
          </li>
          <li>
            Use Operations → Analytics & conversions → Invitations & onboarding
            to see delivery and account progress.
          </li>
        </ol>
      </section>
    </main>
  );
}

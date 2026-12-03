"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Copy, Check, Users, History } from "lucide-react";
import type { OperationsActor } from "@/lib/operations/model";
type User = {
  id: string;
  username: string;
  name: string;
  role: string;
  is_active: boolean;
  setup_pending: boolean;
  last_login_at: string | null;
};
type Setup = { id: string; username: string; name: string; setupUrl: string };
type Activity = {
  id: string;
  user_id: string | null;
  actor_name: string;
  actor_username: string;
  actor_type: string;
  area: string;
  operation: string;
  targets: Record<string, string>;
  summary: Record<string, unknown>;
  outcome: string;
  created_at: string;
};
const when = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export function TeamAccess() {
  const secret = useRef(""),
    lock = useRef(false);
  const [needsOwner, setNeedsOwner] = useState(false);
  const [actor, setActor] = useState<OperationsActor | null>(null),
    [installed, setInstalled] = useState<boolean | null>(null),
    [access, setAccess] = useState(false),
    [users, setUsers] = useState<User[]>([]),
    [prepared, setPrepared] = useState<Setup[]>([]),
    [seeds, setSeeds] = useState<{ name: string; username: string }[]>([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [activity, setActivity] = useState<Activity[]>([]),
    [page, setPage] = useState(0),
    [person, setPerson] = useState(""),
    [outcome, setOutcome] = useState(""),
    [more, setMore] = useState(false),
    [copied, setCopied] = useState("");
  async function post(data: Record<string, unknown>) {
    const r = await fetch("/api/operations/team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret.current ? { "x-setup-secret": secret.current } : {}),
      },
      body: JSON.stringify(data),
    });
    const b = await r.json();
    if (!r.ok || !b.ok)
      throw Error(b.message || "Team access could not be confirmed.");
    return b;
  }
  async function load() {
    const b = await post({ op: "status" });
    setInstalled(b.installed);
    setNeedsOwner(!!b.needsOwnerSetup);
    setUsers(b.users);
    setAccess(true);
  }
  useEffect(() => {
    const names = (new URLSearchParams(location.search).get("users") || "")
      .split(",")
      .filter((n) => /^[a-z][a-z0-9._-]{2,39}$/.test(n))
      .slice(0, 10);
    let live = true;
    fetch("/api/operations/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (b) => {
        if (!live) return;
        if (!b.ok) throw Error(b.message || "Could not check team access.");
        setSeeds(
          [...new Set(names)].map((username) => ({
            username,
            name: username[0].toUpperCase() + username.slice(1),
          })),
        );
        setInstalled(!!b.installed);
        setNeedsOwner(!!b.needsOwnerSetup);
        setActor(b.actor || null);
        if (b.actor?.role === "owner") {
          await load();
        }
      })
      .catch(() => {
        if (live) setMessage("Could not check team access. Refresh to retry.");
      });
    return () => {
      live = false;
    };
    // Initial discovery only; subsequent reads are explicit owner actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!access || !installed) return;
    const c = new AbortController();
    fetch("/api/operations/team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret.current ? { "x-setup-secret": secret.current } : {}),
      },
      body: JSON.stringify({
        op: "activity",
        userId: person || null,
        outcome: outcome || null,
        page,
      }),
      signal: c.signal,
    })
      .then((r) => r.json())
      .then((b) => {
        if (!c.signal.aborted) {
          if (!b.ok) throw Error(b.message);
          setActivity(b.result.slice(0, 50));
          setMore(b.result.length > 50);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      });
    return () => c.abort();
  }, [access, installed, page, person, outcome, users]);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Could not confirm this action.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function bootstrap(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    if (d.get("password") !== d.get("confirm_password")) {
      setMessage("The passwords do not match.");
      return;
    }
    await run(async () => {
      secret.current = String(d.get("secret"));
      const b = await post({
        op: "bootstrap",
        username: d.get("username"),
        name: d.get("name"),
        password: d.get("password"),
        staff: seeds,
        confirm: true,
      });
      secret.current = "";
      setActor(b.actor);
      setPrepared(b.prepared);
      await load();
      setMessage(
        "Individual access is enabled. Share each private setup link only with that teammate.",
      );
    });
  }
  async function change(user: User, op: "reset" | "active") {
    if (
      op === "reset" &&
      !user.setup_pending &&
      !window.confirm(
        `Reset ${user.name}’s password and sign them out of all devices?`,
      )
    )
      return;
    if (
      op === "active" &&
      user.is_active &&
      !window.confirm(`Disable ${user.name} and revoke their sessions?`)
    )
      return;
    await run(async () => {
      const b = await post(
        op === "reset"
          ? { op, id: user.id, confirm: true }
          : { op, id: user.id, active: !user.is_active, confirm: true },
      );
      if (op === "reset")
        setPrepared((p) => [...p.filter((i) => i.id !== user.id), b.result]);
      await load();
      setMessage(
        op === "reset"
          ? "New private setup link ready. Older links and sessions no longer work."
          : "Access updated.",
      );
    });
  }
  const owner = actor?.role === "owner" || access;
  return (
    <main className="app-page app-stack">
      <div className="app-title">
        <div>
          <Link href="/operations" className="text-sm underline">
            ← Operations
          </Link>
          <h1 className="mt-3">Team & activity</h1>
          <p>Individual access and a record of Operations work.</p>
        </div>
        {actor && (
          <span className="text-sm">
            {actor.name} · {actor.username}
          </span>
        )}
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {message}
      </p>
      {actor?.role === "operator" ? (
        <section className="app-panel">
          <h2>Owner access required</h2>
          <p>Ask the owner to manage team access or review the activity log.</p>
        </section>
      ) : !access && installed !== false && !needsOwner ? (
        <section className="app-panel max-w-xl">
          <h2>Owner access</h2>
          <Link
            href="/operations/login?next=%2Foperations%2Fteam"
            className="app-button primary mt-4"
          >
            Sign in with your owner account
          </Link>
          <details className="mt-5">
            <summary className="cursor-pointer text-sm">
              Owner recovery access
            </summary>
            <form
              className="mt-3 flex flex-wrap gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                void run(async () => {
                  secret.current = String(d.get("secret"));
                  await load();
                });
              }}
            >
              <label className="app-label">
                Owner recovery secret
                <input
                  className="app-input"
                  name="secret"
                  type="password"
                  required
                  autoComplete="off"
                />
              </label>
              <button disabled={busy} className="app-button">
                Open team controls
              </button>
            </form>
          </details>
        </section>
      ) : null}
      {(installed === false || needsOwner) && (!actor || owner) && (
        <section className="app-panel max-w-2xl">
          <h2>Enable individual Operations access</h2>
          <p className="mt-2 text-sm">
            Create your owner login once. Teammates will choose their own
            passwords.
          </p>
          <form className="mt-5 grid gap-4" onSubmit={bootstrap}>
            <label className="app-label">
              Owner recovery secret
              <input
                className="app-input"
                name="secret"
                type="password"
                required
                autoComplete="off"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="app-label">
                Your name
                <input
                  className="app-input"
                  name="name"
                  required
                  maxLength={100}
                  autoComplete="name"
                />
              </label>
              <label className="app-label">
                Your owner username
                <input
                  className="app-input"
                  name="username"
                  required
                  pattern="[a-z][a-z0-9._-]{2,39}"
                  maxLength={40}
                  autoComplete="username"
                  autoCapitalize="none"
                />
              </label>
            </div>
            <label className="app-label">
              Your password
              <input
                className="app-input"
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
            <label className="app-label">
              Confirm your password
              <input
                className="app-input"
                name="confirm_password"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
            {!!seeds.length && (
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium">Create these teammates too</p>
                <ul className="mt-2 text-sm">
                  {seeds.map((s) => (
                    <li key={s.username}>
                      {s.name} · {s.username}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" required className="mt-1" />
              Enable staff access and its private activity history. Existing
              customer accounts and rewards stay intact.
            </label>
            <button className="app-button primary" disabled={busy}>
              Enable access & create accounts
            </button>
          </form>
        </section>
      )}
      {!!prepared.length && owner && (
        <section className="app-panel">
          <h2>Private setup links</h2>
          <p className="mt-2 text-sm text-muted-text">
            Share each link privately. It works once, expires in seven days and
            lets that person set their password.
          </p>
          <div className="mt-4 grid gap-4">
            {prepared.map((u) => (
              <div
                key={u.id}
                className="min-w-0 rounded-lg border border-border p-3"
              >
                <p className="font-medium">
                  {u.name} · {u.username}
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    aria-label={`Setup link for ${u.name}`}
                    className="app-input min-w-0 flex-1"
                    value={u.setupUrl}
                    readOnly
                  />
                  <button
                    className="app-button"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(u.setupUrl)
                        .then(() => setCopied(u.id))
                        .catch(() =>
                          setMessage("Select and copy the setup link."),
                        )
                    }
                  >
                    {copied === u.id ? <Check size={16} /> : <Copy size={16} />}
                    Copy
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button className="app-button mt-4" onClick={() => setPrepared([])}>
            Hide setup links
          </button>
        </section>
      )}
      {access && installed && !needsOwner && (
        <>
          <section className="app-panel app-stack">
            <h2 className="flex items-center gap-2">
              <Users size={18} />
              Team
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Operations team accounts</caption>
                <thead>
                  <tr>
                    {[
                      "Name",
                      "Username",
                      "Access",
                      "Last sign-in",
                      "Actions",
                    ].map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr className="border-t border-border" key={u.id}>
                      <th className="p-2 font-medium">{u.name}</th>
                      <td className="p-2">{u.username}</td>
                      <td className="p-2">
                        {!u.is_active
                          ? "Disabled"
                          : u.setup_pending
                            ? "Setup pending"
                            : u.role === "owner"
                              ? "Owner"
                              : "Active"}
                      </td>
                      <td className="p-2">{when(u.last_login_at)}</td>
                      <td className="p-2">
                        <div className="flex gap-2">
                          <button
                            className="app-button"
                            disabled={busy || !u.is_active}
                            onClick={() => void change(u, "reset")}
                          >
                            {u.setup_pending ? "Setup link" : "Reset access"}
                          </button>
                          <button
                            className="app-button"
                            disabled={busy}
                            onClick={() => void change(u, "active")}
                          >
                            {u.is_active ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form
              className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget,
                  d = new FormData(form);
                void run(async () => {
                  const b = await post({
                    op: "create",
                    name: d.get("name"),
                    username: d.get("username"),
                  });
                  setPrepared((p) => [...p, b.result]);
                  await load();
                  form.reset();
                  setMessage(
                    "Team account created. Share the private setup link.",
                  );
                });
              }}
            >
              <label className="app-label">
                Name
                <input
                  className="app-input"
                  name="name"
                  required
                  maxLength={100}
                />
              </label>
              <label className="app-label">
                Username
                <input
                  className="app-input"
                  name="username"
                  required
                  pattern="[a-z][a-z0-9._-]{2,39}"
                  maxLength={40}
                  autoCapitalize="none"
                />
              </label>
              <button className="app-button self-end" disabled={busy}>
                Add teammate
              </button>
            </form>
          </section>
          <section className="app-panel app-stack">
            <h2 className="flex items-center gap-2">
              <History size={18} />
              Activity
            </h2>
            <div className="flex flex-wrap gap-3">
              <label className="app-label">
                Person
                <select
                  className="app-input"
                  value={person}
                  onChange={(e) => {
                    setPerson(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">Everyone</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="app-label">
                Result
                <select
                  className="app-input"
                  value={outcome}
                  onChange={(e) => {
                    setOutcome(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">All results</option>
                  <option value="completed">Completed</option>
                  <option value="rejected">Rejected</option>
                  <option value="started">Started / not confirmed</option>
                  <option value="unconfirmed">Check outcome</option>
                </select>
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Operations activity log</caption>
                <thead>
                  <tr>
                    {["When · IST", "Who", "Action", "Record", "Result"].map(
                      (h) => (
                        <th className="p-2" key={h}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {activity.map((a) => (
                    <tr key={a.id} className="border-t border-border">
                      <td className="whitespace-nowrap p-2">
                        {when(a.created_at)}
                      </td>
                      <td className="p-2">
                        <span className="font-medium">{a.actor_name}</span>
                        <span className="block text-xs text-muted-text">
                          {a.actor_username}
                        </span>
                      </td>
                      <td className="p-2">
                        {a.operation.replaceAll("_", " ")}
                        <span className="block text-xs text-muted-text">
                          {a.area}
                        </span>
                      </td>
                      <td className="p-2">
                        <details>
                          <summary className="cursor-pointer">
                            View record
                          </summary>
                          <div className="max-w-80 break-all text-xs">
                            {Object.entries(a.targets).map(([k, v]) => (
                              <p key={k}>
                                {k}: {v}
                              </p>
                            ))}
                            {Object.entries(a.summary).map(([k, v]) => (
                              <p key={k}>
                                {k}: {String(v)}
                              </p>
                            ))}
                            <p>Reference: {a.id}</p>
                          </div>
                        </details>
                      </td>
                      <td
                        className="p-2"
                        title={
                          a.outcome === "started" || a.outcome === "unconfirmed"
                            ? "Completion was not confirmed. Check the underlying record before retrying."
                            : undefined
                        }
                      >
                        {
                          (
                            {
                              completed: "Completed",
                              rejected: "Rejected",
                              started: "Started / not confirmed",
                              unconfirmed: "Check outcome",
                            } as Record<string, string>
                          )[a.outcome]
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!activity.length && (
                <p className="py-5 text-sm text-muted-text">
                  No matching activity yet.
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                className="app-button"
                disabled={!page}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span className="text-sm">Page {page + 1}</span>
              <button
                className="app-button"
                disabled={!more}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

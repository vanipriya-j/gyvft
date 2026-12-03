"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
export function StaffLogin({ activate = false }: { activate?: boolean }) {
  const token = useRef("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (activate) {
      token.current =
        new URLSearchParams(location.hash.slice(1)).get("token") || "";
      history.replaceState(null, "", location.pathname + location.search);
    }
  }, [activate]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const d = new FormData(event.currentTarget),
      password = String(d.get("password"));
    if (activate && password !== d.get("confirm")) {
      setMessage("The passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      const r = await fetch("/api/operations/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          activate
            ? { op: "activate", token: token.current, password }
            : { op: "login", username: d.get("username"), password },
        ),
      });
      const b = await r.json();
      if (!r.ok || !b.ok)
        throw Error(b.message || "Sign-in could not be confirmed.");
      const next = new URLSearchParams(location.search).get("next");
      location.assign(
        next &&
          /^\/operations(?:\/|$)/.test(next) &&
          !next.startsWith("/operations/login")
          ? next
          : "/operations",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not sign in.");
      setBusy(false);
    }
  }
  return (
    <main className="app-page">
      <div className="app-panel mx-auto max-w-md">
        <Link href="/" className="text-sm underline">
          GYVFT by Aarla
        </Link>
        <h1 className="mt-5">
          {activate ? "Set up your Operations access" : "Operations sign in"}
        </h1>
        <p className="mt-2 text-sm text-muted-text">
          {activate
            ? "Choose a private password. Your work will be recorded under your team account."
            : "Use your own username and password."}
        </p>
        <form className="mt-6 grid gap-4" onSubmit={submit}>
          {!activate && (
            <label className="app-label">
              Username
              <input
                className="app-input"
                name="username"
                required
                autoComplete="username"
                autoCapitalize="none"
                maxLength={40}
              />
            </label>
          )}
          <label className="app-label">
            {activate ? "New password" : "Password"}
            <input
              className="app-input"
              name="password"
              type="password"
              required
              minLength={activate ? 12 : 1}
              maxLength={128}
              autoComplete={activate ? "new-password" : "current-password"}
            />
          </label>
          {activate && (
            <label className="app-label">
              Confirm password
              <input
                className="app-input"
                name="confirm"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
          )}
          <button className="app-button primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : activate
                ? "Set password & open Operations"
                : "Sign in"}
          </button>
        </form>
        <p role="status" className="mt-4 text-sm">
          {message}
        </p>
        <p className="mt-4 text-xs text-muted-text">
          {activate
            ? "This private setup link works once and is valid for seven days."
            : "Need access or a password reset? Ask the Operations owner."}
        </p>
      </div>
    </main>
  );
}

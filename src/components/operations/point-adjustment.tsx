"use client";
import { useEffect, useRef, useState } from "react";
import type {
  PointAdjustmentInput,
  PointAdjustmentPreview,
} from "@/lib/rewards/adjustment-model";
import { rewardAdjustmentsFile } from "@/lib/database/reward-adjustments-activation";
type Post = (
  body: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<Record<string, unknown>>;
export function PointAdjustment({
  customerId,
  post,
  onChanged,
}: {
  customerId: string;
  post: Post;
  onChanged: () => void;
}) {
  const [installed, setInstalled] = useState<boolean | null>(null),
    [direction, setDirection] = useState<"add" | "remove">("add"),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [preview, setPreview] = useState<PointAdjustmentPreview | null>(null),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [approved, setApproved] = useState(false);
  const action = useRef<PointAdjustmentInput | null>(null),
    lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    post({ op: "adjustment_status" }, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted)
          setInstalled(!!(r.result as { installed: boolean }).installed);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setMessage(e.message);
      });
    return () => controller.abort();
  }, [post]);
  function edit() {
    setPreview(null);
    action.current = null;
    setMessage("");
  }
  async function run(kind: "activate" | "preview" | "apply") {
    if (lock.current) return;
    lock.current = true;
    setBusy(kind);
    setMessage("");
    try {
      if (kind === "activate") {
        await post({ op: "adjustment_setup", confirm: true });
        setInstalled(true);
        setApproved(false);
        setMessage("Point adjustments enabled. No balance was changed.");
        return;
      }
      if (kind === "preview") {
        const n = Number(amount);
        if (
          !/^\d+$/.test(amount) ||
          !Number.isInteger(n) ||
          n < 1 ||
          n > 1000000
        )
          throw Error("Enter a whole number of points.");
        if (reason.trim().length < 8)
          throw Error("Add a clear reason of at least 8 characters.");
        if (!action.current)
          action.current = {
            requestId: crypto.randomUUID(),
            customerId,
            points: direction === "add" ? n : -n,
            reason: reason.trim(),
          };
        const r = await post({
          op: "adjustment_preview",
          input: action.current,
        });
        setPreview(r.result as PointAdjustmentPreview);
      } else {
        if (!preview || !action.current) return;
        const r = await post({
          op: "adjustment_apply",
          input: action.current,
          token: preview.token,
          confirm: true,
        });
        setMessage(String((r.result as { message: string }).message));
        setPreview(null);
        action.current = null;
        setAmount("");
        setReason("");
        onChanged();
      }
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "The adjustment could not be confirmed. Retry the same action.",
      );
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  return (
    <section
      className="ops-point-adjustment"
      aria-label="Adjust customer points"
    >
      <h3>Adjust points</h3>
      {installed === null ? (
        <p role="status">Checking adjustment access…</p>
      ) : !installed ? (
        <>
          <p className="text-sm text-muted-text">
            One-time setup: enable the history for manual additions and
            removals. This step does not change any points. The adjustment form
            appears immediately afterwards and is then available to authorised
            Operations users.
          </p>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            I approve this one-time setup. No points will be added or removed.
          </label>
          <div className="app-actions">
            <button
              className="app-button primary"
              disabled={!!busy || !approved}
              onClick={() => void run("activate")}
            >
              {busy === "activate" ? "Enabling…" : "Enable manual adjustments"}
            </button>
            <a
              className="text-xs underline"
              href={`https://github.com/vanipriya-j/gyvft/blob/main/supabase/migrations/${rewardAdjustmentsFile}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Review storage update
            </a>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-text mt-2">
            For a manual bonus or balance correction. To award points for a
            purchase, use Review order on that purchase.
          </p>
          <form
            className="ops-point-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run("preview");
            }}
          >
            <label>
              Action
              <select
                aria-label="Action"
                className="app-input"
                value={direction}
                disabled={!!busy}
                onChange={(e) => {
                  setDirection(e.target.value as "add" | "remove");
                  edit();
                }}
              >
                <option value="add">Add points</option>
                <option value="remove">Remove points</option>
              </select>
            </label>
            <label>
              Points
              <input
                className="app-input"
                type="number"
                min={1}
                max={1000000}
                step={1}
                required
                value={amount}
                disabled={!!busy}
                onChange={(e) => {
                  setAmount(e.target.value);
                  edit();
                }}
              />
            </label>
            <label className="ops-point-reason">
              Reason
              <input
                className="app-input"
                required
                minLength={8}
                maxLength={500}
                value={reason}
                disabled={!!busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  edit();
                }}
                placeholder="Why are these points being adjusted?"
              />
            </label>
            <button className="app-button" disabled={!!busy}>
              {busy === "preview" ? "Preparing…" : "Preview change"}
            </button>
          </form>
          {preview && (
            <div className="ops-point-preview">
              <p>
                <strong>{preview.before}</strong>
                <span aria-hidden="true"> → </span>
                <strong>{preview.after}</strong> available points
              </p>
              <p className="text-sm text-muted-text">
                {preview.change > 0
                  ? `Add ${preview.change}`
                  : `Remove ${-preview.change}`}{" "}
                points · {reason.trim()}
              </p>
              {preview.change > 0 && (
                <p className="mt-2 text-xs text-muted-text">
                  Added points are available immediately and expire after 365
                  days.
                </p>
              )}
              <div className="app-actions">
                <button
                  type="button"
                  className="app-button primary"
                  disabled={!!busy}
                  onClick={() => void run("apply")}
                >
                  {busy === "apply" ? "Applying…" : "Apply adjustment"}
                </button>
                <button
                  className="app-button"
                  disabled={!!busy}
                  onClick={() => {
                    setPreview(null);
                    action.current = null;
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
      <p role="status" className="mt-3 text-sm">
        {message}
      </p>
    </section>
  );
}

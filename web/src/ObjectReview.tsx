import { useState } from "react";
import type { ReviewState } from "./types";

export function ObjectReview({ state, writable, disabled, onComplete }: {
  state: ReviewState;
  writable: boolean;
  disabled?: boolean;
  onComplete: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function complete() {
    setBusy(true);
    setError("");
    try {
      await onComplete();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not complete review. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="object-review">
    <span className="muted" role="status">{state === "inbox" ? "Awaiting review" : "Processed"}</span>
    {state === "inbox" && writable && <button className="secondary" disabled={busy || disabled} onClick={() => void complete()}>{busy ? "Completing review…" : "Mark processed"}</button>}
    {error && state === "inbox" && <p role="alert" className="form-error">{error}</p>}
  </div>;
}

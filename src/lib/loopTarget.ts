import { ApiError, UnauthorizedError } from "../api/client";
import type { LoopDetail } from "../api/evalve";
import { hundredthsText, meanText, toHundredths } from "./format";

export const TARGET_REQUEST_TIMEOUT_MS = 15_000;

export const SESSION_GROUPS = [
  { value: "consistent_fail", label: "Consistent fail" },
  { value: "inconsistent", label: "Inconsistent" },
  { value: "consistent_pass", label: "Consistent pass" },
] as const;

export type ControlExperiment = LoopDetail["experiments"][number];

export function controlExperiment(loop: Pick<LoopDetail, "experiments">): ControlExperiment | null {
  return loop.experiments.find((experiment) => experiment.number === 0) ?? null;
}

// The lowest two-decimal target above the exact Control mean: "0.6650" gives
// "0.67". Used only to explain a confirmed rejection; never above 1.
function minimumTarget(controlMean: string): string | null {
  const below = toHundredths(controlMean, "down");
  return below == null ? null : hundredthsText(Math.min(below + 1, 100));
}

// Presentation only: the backend owns all means, groups and decisions. A Loop
// still waiting for a target cannot have an exact mean of 1: that would end
// already_passing. Its reported mean can nevertheless round to 1.
export function targetHelp(controlMean: string): string {
  const shown = meanText(controlMean);
  return shown === "1.00"
    ? "The Control Experiment's mean pass^k rounds to 1.00. You can set a target of 1.00. You cannot change it after setting it."
    : `Choose a target above the Control Experiment's mean pass^k, ${shown}. You cannot change it after setting it.`;
}

// The Teammate types a decimal between 0 and 1. It is rounded up to two
// decimals on its digits, not on a float ("0.821" becomes "0.83"), so a target
// is never lower than the typed value. The API gets the rounded value. Do not
// compare with the rounded Control mean here: the backend checks its exact mean.
export function parseTarget(value: string): { target: string; error: null } | { target: null; error: string } {
  const hundredths = toHundredths(value.trim(), "up");
  if (hundredths == null) return { target: null, error: "Enter the target as a decimal between 0 and 1, such as 0.85." };
  if (hundredths > 100) return { target: null, error: "Enter a target between 0 and 1." };
  return { target: hundredthsText(hundredths), error: null };
}

export function targetRejection(error: unknown, submitted: string, controlMean: string): string {
  if (error instanceof UnauthorizedError) return "Your sign-in ended. Set the target after you sign in again.";
  const detail = error instanceof ApiError ? error.detail : null;
  const message = detail ?? "The target was not accepted. Check the value and try again.";
  // The API reports the mean to four decimals and the page shows two. Only a
  // confirmed rejection at or above the exact mean establishes that the next
  // input step is the minimum. A rounded-up mean can otherwise equal a
  // perfectly valid submitted target.
  const minimum = minimumTarget(controlMean);
  if (error instanceof ApiError && error.status === 422 && minimum != null && Number(submitted) >= Number(controlMean) && Number(submitted) < 1) {
    return `${message} The Control Experiment's mean pass^k shown is rounded. Minimum target: ${minimum}.`;
  }
  return message;
}

export function evaluatorVerdict(evaluation: { counts?: boolean; passed: boolean | null }): string {
  if (evaluation.counts === false) return "Not included — evaluator does not apply";
  return evaluation.passed === true ? "Passed" : evaluation.passed === false ? "Failed" : "N/A";
}

export type TargetWait = { kind: "target" | "first_change"; deadline: string | null };

export function targetWait(loop: LoopDetail): TargetWait | null {
  if (loop.status !== "running") return null;
  if (loop.next?.action === "needs_target") return { kind: "target", deadline: loop.needs_target?.idle_deadline ?? null };
  if (loop.next?.action === "needs_change" && loop.needs?.experiment === 1) return { kind: "first_change", deadline: loop.needs.idle_deadline };
  return null;
}

export function canSetTarget(loop: LoopDetail, viewer: string | null): boolean {
  return viewer !== null && viewer === loop.owner_account_id && targetWait(loop)?.kind === "target" && loop.setup.target == null;
}

export function deadlinePassed(deadline: string | null, now: number): boolean {
  return deadline !== null && Date.parse(deadline) <= now;
}

export function timeLeft(deadline: string, now: number): string {
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours ? `${hours}h ` : ""}${minutes}m ${seconds % 60}s`;
}

export function targetWaitText(loop: LoopDetail): string | null {
  if (loop.outcome === "stopped_idle") return "Loop stopped: the wait limit expired";
  const wait = targetWait(loop);
  return wait?.kind === "target" ? "Waiting for your target" : wait?.kind === "first_change" ? "Waiting for the coding agent's first change" : null;
}

export type TargetSaveResult =
  | { kind: "confirmed"; loop: LoopDetail }
  | { kind: "rejected"; error: unknown }
  | { kind: "unknown" };

// A save is never retried automatically. A lost response or a concurrent write
// first needs an authoritative read. A failure of that read keeps submission locked.
export async function saveTargetAndReconcile(send: () => Promise<LoopDetail>, refresh: () => Promise<LoopDetail>): Promise<TargetSaveResult> {
  try {
    return { kind: "confirmed", loop: await send() };
  } catch (error) {
    if (error instanceof UnauthorizedError || (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status))) return { kind: "rejected", error };
    try {
      const loop = await refresh();
      return loop.setup.target != null || loop.status !== "running" || loop.next?.action !== "needs_target"
        ? { kind: "confirmed", loop }
        : { kind: "rejected", error };
    } catch {
      return { kind: "unknown" };
    }
  }
}

// Bound even a read held by the sign-in gate, not just the underlying fetch.
// Abort the fetch too; it may still have saved, which is why callers reconcile.
export async function targetRequest<T>(request: (signal: AbortSignal) => Promise<T>, parent: AbortSignal, timeoutMs = TARGET_REQUEST_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(parent.reason);
  parent.addEventListener("abort", abort, { once: true });
  if (parent.aborted) abort();
  let timeout: ReturnType<typeof setTimeout>;
  let rejectAbort: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener("abort", rejectAbort, { once: true });
    if (controller.signal.aborted) rejectAbort();
    timeout = setTimeout(() => controller.abort(new Error("The status request timed out.")), timeoutMs);
  });
  try {
    return await Promise.race([request(controller.signal), interrupted]);
  } finally {
    clearTimeout(timeout!);
    parent.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectAbort!);
  }
}

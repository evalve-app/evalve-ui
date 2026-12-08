import type { LoopDetail } from "../api/evalve";

export const STATUS_REQUEST_TIMEOUT_MS = 15_000;

export const SESSION_GROUPS = [
  { value: "consistent_fail", label: "Consistent fail" },
  { value: "inconsistent", label: "Inconsistent" },
  { value: "consistent_pass", label: "Consistent pass" },
] as const;

export type ControlExperiment = LoopDetail["experiments"][number];

export function controlExperiment(loop: Pick<LoopDetail, "experiments">): ControlExperiment | null {
  return loop.experiments.find((experiment) => experiment.number === 0) ?? null;
}

// The backend sends each mean and target as a decimal string with its full
// precision ("0.79996", or many digits for a third). The helpers below work on
// those digits, never on a float, so a display or a comparison cannot drift.

// A decimal string of the 0–1 scale without an exponent ("3.3E-8" becomes "0.000000033").
function plain(value: string): string {
  return /e/i.test(value) ? Number(value).toFixed(20) : value.trim();
}

// The value rounded to `places` decimals, with exact halfway values rounded up.
// "0.805" at 2 places is "0.81"; "0.99996" at 2 places is "1.00".
function roundHalfUp(value: string, places: number): string {
  const [whole, fraction = ""] = plain(value).split(".");
  const digits = fraction.padEnd(places + 1, "0");
  let kept = BigInt(whole + digits.slice(0, places));
  if (digits[places] >= "5") kept += 1n;
  const text = kept.toString().padStart(places + 1, "0");
  return places ? `${text.slice(0, -places)}.${text.slice(-places)}` : text;
}

// -1, 0 or 1 as `a` is below, equal to or above `b`.
export function compareDecimal(a: string, b: string): number {
  const [aw, af = ""] = plain(a).split(".");
  const [bw, bf = ""] = plain(b).split(".");
  const width = Math.max(af.length, bf.length);
  const difference = BigInt(aw + af.padEnd(width, "0")) - BigInt(bw + bf.padEnd(width, "0"));
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

// The backend's comparison rule (sc-646): both sides round to two decimals on
// the 0–1 scale, halfway up, and the score reaches the target when it is at least
// the target. The dashboard never decides an outcome with it. It only explains one.
export function reachesAfterRounding(score: string, target: string): boolean {
  return compareDecimal(roundHalfUp(score, 2), roundHalfUp(target, 2)) >= 0;
}

// Shift the decimal point without converting the backend value to a floating-point number.
function percentText(value: string): string {
  const [whole, fraction = ""] = plain(value).split(".");
  const integer = Number(whole) * 100 + Number(fraction.slice(0, 2).padEnd(2, "0"));
  const decimals = fraction.slice(2).replace(/0+$/, "");
  return `${integer}${decimals ? `.${decimals}` : ""}%`;
}

export function reliabilityPercent(score: string | null | undefined, target?: string): string {
  if (score == null) return "—";
  const shown = roundHalfUp(score, 2);
  // Keep an actual score distinct from 0%, 100%, or a target it only reached through rounding.
  const boundary = compareDecimal(shown, "0") === 0 || compareDecimal(shown, "1") === 0 ? shown : target;
  const precise = boundary && compareDecimal(score, boundary) !== 0 && shown === roundHalfUp(boundary, 2)
    ? plain(score)
    : shown;
  return percentText(precise);
}

export function loopTarget(setup: Pick<LoopDetail["setup"], "effective_target" | "target">): string | undefined {
  return setup.effective_target ?? setup.target ?? undefined;
}

export function requiresPerfectCandidate(setup: Pick<LoopDetail["setup"], "target" | "improvement_over_control" | "effective_target">): boolean {
  return setup.target == null && setup.improvement_over_control != null
    && setup.effective_target != null && compareDecimal(setup.effective_target, "1") === 0;
}

export function reliabilityTarget(target: string | undefined): string {
  return target == null ? "—" : percentText(target);
}

export function reliabilityTone(score: string | null, control: string | null, metTarget: boolean): "success" | "destructive" | undefined {
  if (score == null) return undefined;
  if (metTarget) return "success";
  if (control != null && compareDecimal(score, control) < 0) return "destructive";
}

export function reliabilityRoundingNote(score: string | null | undefined, target: string | undefined): string | null {
  if (score == null || target == null || compareDecimal(score, target) >= 0 || !reachesAfterRounding(score, target)) return null;
  return `Met the target after rounding to ${percentText(roundHalfUp(target, 2))} for the target check.`;
}

export const FIRST_CHANGE_TEXT = "Waiting for the coding agent's first change";

// The complete Runs of the Control Experiment, in order. Together they decide
// which evaluations count in each Run of the Loop, so the backend changes the
// evidence of a Run each time this list grows (`counted_evaluators`).
export function completeRuns(control: ControlExperiment | null): ControlExperiment["runs"] {
  return control?.runs.filter((run) => run.result?.outcome === "complete") ?? [];
}

// A running Loop that waits for the coding agent to submit the change of
// Experiment 1, with the backend's deadline for it. Null in every other state.
export function firstChangeWait(loop: Pick<LoopDetail, "status" | "next" | "needs">): { deadline: string | null } | null {
  if (loop.status !== "running" || loop.next?.action !== "needs_change" || loop.needs?.experiment !== 1) return null;
  return { deadline: loop.needs.idle_deadline };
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

export function evaluatorVerdict(evaluation: { counts?: boolean; passed: boolean | null }): string {
  if (evaluation.counts === false) return "Not included — evaluator does not apply";
  return evaluation.passed === true ? "Passed" : evaluation.passed === false ? "Failed" : "N/A";
}

// Bound even a read held by the sign-in gate, not just the underlying fetch.
// Abort the fetch too, so a status check at the deadline cannot hang the page.
export async function boundedRequest<T>(request: (signal: AbortSignal) => Promise<T>, parent: AbortSignal, timeoutMs = STATUS_REQUEST_TIMEOUT_MS): Promise<T> {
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

// The fields of the setup card of a loop: the name, the hypothesis, the cohort
// version, the gating evaluators, what may change and the rules of the loop.
// The card shows only what the loop carries on the server. A field that the
// loop does not carry shows a dash, never a default value.
import { versionLabel } from "./cohorts";
import { CHANGE_FIELD_LABELS, type ChangeField, type EvalveSetup, type LoopSettings } from "./loops";
import { hundredthsText, meanText } from "./format";
import { reliabilityTarget, requiresPerfectCandidate } from "./loopTarget";
import type { LoopDetail } from "../api/evalve";

// What the card shows for a field that the loop does not carry.
export const ABSENT = "—";

// The cohort version that the loop replays.
export type SetupCohort = { name: string; version: string; caseCount: number };

export type SetupFields = {
  name: string;
  hypothesis: string;
  cohort: string; // "Refund requests · v3 (23 cases)"
  gatingEvaluators: string[]; // one dash when the loop names none
  changes: string[]; // one dash when the loop names none
  greenRuns: string;
  maxRuns: string;
  budget: string; // "$5.00"
  rules?: { n: string; k: string; target: string; maxExperiments: string };
};

// The cohort version with id `cohortVersionId` among the cohorts of the agent.
// `versionsByCohort` maps a cohort id to its versions, and has no entry for a
// cohort whose versions did not load. Null when no loaded cohort has the version.
export function findSetupCohort(
  cohorts: { id: string; name: string }[],
  versionsByCohort: Record<string, { id: string; version: number; display_version?: string | null; session_count: number }[] | undefined>,
  cohortVersionId: string | null,
): SetupCohort | null {
  for (const cohort of cohorts) {
    const version = versionsByCohort[cohort.id]?.find((v) => v.id === cohortVersionId);
    if (version) return { name: cohort.name, version: versionLabel(version), caseCount: version.session_count };
  }
  return null;
}

// A budget in USD with two decimals: "5.00" and 1.5 give "$5.00" and "$1.50".
export function usd(budget: string | number | null | undefined): string {
  const n = budget == null || budget === "" ? NaN : Number(budget);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : ABSENT;
}

// "Refund requests · v3 (23 cases)". The setup card and the cohort version list of the New loop page show this text.
export function cohortVersionText(cohort: SetupCohort): string {
  return `${cohort.name} · ${cohort.version} (${cohort.caseCount} ${cohort.caseCount === 1 ? "case" : "cases"})`;
}

// The values that a person sets in the editable setup card of the New loop page.
export type SetupValues = {
  name: string;
  hypothesis: string;
  cohortVersionId: string;
  evaluators: string[]; // the names of the gating evaluators
  changes: ChangeField[];
  rigor: Rigor;
  n: string; // blank: from the Rigor
  k: string; // blank: from the Rigor
  improvement: string; // the Improvement over Control in percent. Blank: from the Rigor
  target: string; // the absolute Target in percent. Blank: the Target follows the Improvement over Control
  maxExperiments: string;
  budget: number; // USD
  draftPr: boolean;
};

type NewLoopChange = Exclude<ChangeField, "model_params">;
export type LoopChangeOptions = { changes: NewLoopChange[]; draftPr: boolean };

export function draftPrAvailability(changes: readonly ChangeField[], locked = false) {
  const needsSystemPrompt = !changes.includes("system_prompt");
  return { disabled: locked || needsSystemPrompt, needsSystemPrompt };
}

export function updateLoopChangeOptions(
  current: LoopChangeOptions,
  change: Partial<Pick<SetupValues, "changes" | "draftPr">>,
  locked: boolean,
): LoopChangeOptions {
  if (locked) return current;
  // Keep the selection order used by the handoff prompt.
  const changes = change.changes?.filter((field): field is NewLoopChange => field !== "model_params") ?? current.changes;
  return { changes, draftPr: !draftPrAvailability(changes).disabled && (change.draftPr ?? current.draftPr) };
}

export type Rigor = "low" | "medium" | "high";
export const RIGOR_LABELS: Record<Rigor, string> = { low: "Low", medium: "Medium", high: "High" };

// A copy of the backend's `rigor_runs` (evalve-backend, src/evalve_backend/loop_rules.py): the n and k that
// preflight gives a Loop of this Rigor and cohort size. Keep the two tables the same.
export function rigorRuns(rigor: Rigor, caseCount: number): { n: number; k: number } {
  const presets: Record<Rigor, [number, number]> = caseCount < 10
    ? { low: [3, 1], medium: [5, 2], high: [10, 3] }
    : caseCount <= 50
      ? { low: [2, 1], medium: [4, 2], high: [6, 3] }
      : { low: [2, 1], medium: [3, 2], high: [5, 3] };
  const [n, k] = presets[rigor];
  return { n, k };
}

// Convert an absolute percentage to a decimal share without losing precision.
export function parseTarget(value: string): { target: string; error: null } | { target: null; error: string } {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return { target: null, error: "Enter a percentage between 0 and 100." };
  const percent = Number(match[1]);
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (percent > 100 || (percent === 100 && fraction)) return { target: null, error: "Enter a percentage between 0 and 100." };
  return { target: hundredthsText(percent) + fraction, error: null };
}

function positiveInteger(text: string): number | null {
  const value = Number(text);
  return /^\d+$/.test(text.trim()) && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export const RIGOR_TARGET_SHARE: Record<Rigor, string> = { low: "0.5", medium: "0.75", high: "0.9" };

// A percent from 1 to 100 as a share of 1, with no float: "33.3" gives "0.333" and "100" gives "1".
// The bounds compare the digits, so a value just above 100 cannot round into range.
function parseImprovement(value: string): string | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const percent = BigInt(match[1]);
  const hasFraction = /[1-9]/.test(match[2] ?? "");
  if (percent < 1n || percent > 100n || (percent === 100n && hasFraction)) return null;
  const whole = match[1].padStart(3, "0");
  const units = whole.slice(0, -2).replace(/^0+(?=\d)/, "");
  const fraction = (whole.slice(-2) + (match[2] ?? "")).replace(/0+$/, "");
  return fraction ? `${units}.${fraction}` : units;
}

export const EXAMPLE_CONTROL_PERCENT = 60;

export function exampleTargetPercent(share: string): number {
  const [whole, fraction = ""] = share.split(".");
  const scale = 10n ** BigInt(fraction.length);
  const gap = BigInt(100 - EXAMPLE_CONTROL_PERCENT);
  const increase = BigInt(whole + fraction) * gap;
  return EXAMPLE_CONTROL_PERCENT + Number((2n * increase + scale) / (2n * scale));
}

export function newLoopRules(values: Pick<SetupValues, "rigor" | "n" | "k" | "improvement" | "target" | "maxExperiments" | "budget">, caseCount: number | null) {
  const nOverride = values.n.trim() !== "";
  const kOverride = values.k.trim() !== "";
  const fromRigor = caseCount === null ? null : rigorRuns(values.rigor, caseCount);
  const n = nOverride ? positiveInteger(values.n) : fromRigor?.n ?? null;
  const k = kOverride ? positiveInteger(values.k) : fromRigor?.k ?? null;
  const improvementGiven = values.improvement.trim() !== "";
  const targetGiven = values.target.trim() !== "";
  const improvementEntered = improvementGiven ? parseImprovement(values.improvement) : null;
  const target = targetGiven ? parseTarget(values.target) : { target: null, error: null };
  const maxExperiments = positiveInteger(values.maxExperiments);
  const errors = {
    n: nOverride && n === null ? "Enter a whole number of Runs greater than zero." : null,
    k: kOverride && k === null ? "Enter a whole number of reliability attempts greater than zero." : null,
    compatibility: n !== null && k !== null && n < k
      ? `Choose at least ${k} Runs per Experiment, or lower the number of reliability attempts.`
      : null,
    improvement: improvementGiven && improvementEntered === null ? "Enter an Improvement over Control from 1 to 100." : null,
    target: target.error,
    targetChoice: improvementGiven && targetGiven ? "Give an Improvement over Control or an absolute Target, not both." : null,
    maxExperiments: maxExperiments === null ? "Enter an Experiment limit of at least 1, as a whole number." : null,
    budget: !Number.isFinite(values.budget) || values.budget <= 0 ? "Enter a Loop budget above 0 USD." : null,
  };
  const maxCompleteRuns = n === null || maxExperiments === null ? null : BigInt(n) * (1n + 2n * BigInt(maxExperiments));
  return {
    rigor: values.rigor,
    rigorN: fromRigor?.n ?? null,
    rigorK: fromRigor?.k ?? null,
    n,
    k,
    nOverride,
    kOverride,
    target: target.target, // the absolute Target, or null when the Target follows the Improvement over Control
    improvementEntered, // the Improvement over Control that the Teammate entered, as a share of 1
    effectiveImprovement: targetGiven ? null : improvementGiven ? improvementEntered : RIGOR_TARGET_SHARE[values.rigor], // the one the Loop will use
    maxExperiments,
    maxCompleteRuns,
    errors,
  };
}

export type NewLoopRules = ReturnType<typeof newLoopRules>;

// The line under the Rigor cards: "4 Runs per Experiment · reliability across 2 attempts · close 50% of Control's shortfall from 100%".
// A Target that is not valid yet has no part: its field shows the error.
export function rulesSummary(rules: NewLoopRules): string {
  const target = rules.target !== null ? `target ${reliabilityTarget(rules.target)}`
    : rules.effectiveImprovement !== null ? `close ${reliabilityTarget(rules.effectiveImprovement)} of Control's shortfall from 100%`
    : null;
  return [
    `${rules.n ?? ABSENT} Runs per Experiment`,
    `reliability across ${rules.k ?? ABSENT} ${rules.k === 1 ? "attempt" : "attempts"}`,
    ...(target ? [target] : []),
  ].join(" · ");
}

// "Medium · 5 Runs · k 2" for a started Loop, with a note for each of n and k that differs from the Rigor table.
// - `caseCount`: the size of the cohort version. Null while it loads: the text then has no note.
// Null for a Loop stored before the Rigor: its n and k show alone.
export function savedRigorText(setup: Pick<LoopDetail["setup"], "rigor" | "n" | "k">, caseCount: number | null): string | null {
  if (!setup.rigor) return null;
  const n = setup.n ?? null;
  const preset = caseCount === null ? null : rigorRuns(setup.rigor, caseCount);
  const byHand = preset ? [n !== null && n !== preset.n && "Runs", setup.k !== preset.k && "k"].filter(Boolean) : [];
  const note = byHand.length ? ` (${byHand.join(" and ")} set by hand)` : "";
  return `${RIGOR_LABELS[setup.rigor]} · ${n ?? ABSENT} Runs · k ${setup.k}${note}`;
}

// The Target of a started Loop: absolute, or relative to the Control Experiment and then known only after it.
export function savedTargetText(setup: Pick<LoopDetail["setup"], "target" | "improvement_over_control" | "effective_target">): string {
  if (setup.target != null) return `${reliabilityTarget(setup.target)} (absolute)`;
  // Neither rule is stored: show the Target that the backend compares with, if any.
  if (setup.improvement_over_control == null) return setup.effective_target == null ? ABSENT : reliabilityTarget(setup.effective_target);
  const rule = `Control + ${reliabilityTarget(setup.improvement_over_control)} of the shortfall`;
  if (setup.effective_target == null) return `${rule}, set after the Control Experiment`;
  const target = `${reliabilityTarget(setup.effective_target)} (${rule})`;
  return requiresPerfectCandidate(setup) ? `${target}. Candidate and Confirmation both require a perfect score.` : target;
}

const list = (items: string[] | null | undefined): string[] => (items?.length ? items : [ABSENT]);

// - `evalve`: the setup in the loop settings line of the runner. Null for a loop that the old skill made.
// - `settings`: the settings of a loop that the old skill made. They hold no
//   count of green runs and no cap on runs, so these two fields show a dash.
// - `cohort`: null while the cohort loads, and when the server does not have it.
// A loop always has a name: a loop with no name in its settings shows the name of its experiments.
export function setupFields(loop: { slug: string; hypothesis: string; evalve: EvalveSetup | null; settings: LoopSettings | null; cohort: SetupCohort | null }): SetupFields {
  const { slug, hypothesis, evalve, settings, cohort } = loop;
  const changes = evalve ? evalve.allowedChanges : settings?.allowed_changes;
  const budget = evalve ? evalve.budgetUsd : settings?.criteria.budget_usd;
  return {
    name: (evalve ? evalve.name : settings?.name) || slug,
    hypothesis: hypothesis || ABSENT,
    cohort: cohort ? cohortVersionText(cohort) : ABSENT,
    gatingEvaluators: list(evalve ? evalve.evaluators : settings?.gate_evaluators),
    changes: list(changes?.map((field) => CHANGE_FIELD_LABELS[field as ChangeField] ?? field)),
    greenRuns: evalve?.requiredGreens != null ? String(evalve.requiredGreens) : ABSENT,
    maxRuns: evalve?.maxAttempts != null ? String(evalve.maxAttempts) : ABSENT,
    budget: usd(budget),
    ...(evalve?.maxExperiments != null ? { rules: {
      n: evalve.n == null ? ABSENT : String(evalve.n),
      k: evalve.k == null ? ABSENT : String(evalve.k),
      target: evalve.target == null ? "Not set" : meanText(evalve.target),
      maxExperiments: String(evalve.maxExperiments),
    } } : {}),
  };
}

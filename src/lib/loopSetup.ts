// The fields of the setup card of a loop: the name, the hypothesis, the cohort
// version, the gating evaluators, what may change and the rules of the loop.
// The card shows only what the loop carries on the server. A field that the
// loop does not carry shows a dash, never a default value.
import { versionLabel } from "./cohorts";
import { CHANGE_FIELD_LABELS, type ChangeField, type EvalveSetup, type LoopSettings } from "./loops";
import { hundredthsText, meanText } from "./format";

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
  n: string;
  k: string;
  target: string;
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

export const DEFAULT_RELIABILITY_ATTEMPTS = 3;
const DEFAULT_TARGET_PERCENT = "100";

// Preview the backend's preflight default (sc-609). A blank override is omitted from the start call.
function automaticRuns(caseCount: number): number {
  return caseCount < 10 ? 10 : caseCount <= 50 ? 5 : 3;
}

// Round the target entered at creation up to whole hundredths.
export function parseTarget(value: string): { target: string; error: null } | { target: null; error: string } {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return { target: null, error: "Enter a percentage between 0 and 100." };
  const percent = Number(match[1]) + (/[1-9]/.test(match[2] ?? "") ? 1 : 0);
  if (percent > 100) return { target: null, error: "Enter a percentage between 0 and 100." };
  return { target: hundredthsText(percent), error: null };
}

function positiveInteger(text: string): number | null {
  const value = Number(text);
  return /^\d+$/.test(text.trim()) && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function newLoopRules(values: Pick<SetupValues, "n" | "k" | "target" | "maxExperiments" | "budget">, caseCount: number | null) {
  const nOverride = values.n.trim() !== "";
  const kOverride = values.k.trim() !== "";
  const defaultN = caseCount === null ? null : automaticRuns(caseCount);
  const n = nOverride ? positiveInteger(values.n) : defaultN;
  const k = kOverride ? positiveInteger(values.k) : DEFAULT_RELIABILITY_ATTEMPTS;
  const target = parseTarget(values.target.trim() || DEFAULT_TARGET_PERCENT);
  const maxExperiments = positiveInteger(values.maxExperiments);
  const errors = {
    n: nOverride && n === null ? "Enter a whole number of Runs greater than zero." : null,
    k: k === null ? "Enter a whole number of reliability attempts greater than zero." : null,
    compatibility: n !== null && k !== null && n < k
      ? `Choose at least ${k} Runs per Experiment, or lower the number of reliability attempts.`
      : null,
    target: target.error,
    maxExperiments: maxExperiments === null ? "Enter an Experiment limit of at least 1, as a whole number." : null,
    budget: !Number.isFinite(values.budget) || values.budget <= 0 ? "Enter a Loop budget above 0 USD." : null,
  };
  const maxCompleteRuns = n === null || maxExperiments === null ? null : BigInt(n) * (1n + 2n * BigInt(maxExperiments));
  return { defaultN, n, k, nOverride, kOverride, target: target.target, maxExperiments, maxCompleteRuns, errors };
}

export type NewLoopRules = ReturnType<typeof newLoopRules>;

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

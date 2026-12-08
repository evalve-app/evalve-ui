// The handoff prompt of the New Loop page. The coding agent starts the Loop
// with the Evalve MCP, and the Evalve backend owns the Loop rules, so the
// handoff prompt has no rules.
import { exampleTargetPercent, EXAMPLE_CONTROL_PERCENT, RIGOR_LABELS, type NewLoopRules, type Rigor } from "./loopSetup";

// The approved setup: the values that a Teammate locks with Approve on the New Loop page, with the
// field names of the Loop API. It has no automatic n and k: the backend
// resolves them from Rigor and cohort size.
export type ApprovedSetup = {
  name: string;
  agent_version: `${string}@${number}`; // backend reference for the approved version
  hypothesis?: string;
  cohort_version_id: string;
  evaluators: { ref: string }[]; // each `name@version`
  allowed_changes: ("system_prompt" | "model")[];
  allowed_models: readonly string[];
  rigor: Rigor;
  n?: number; // only an override of the Rigor
  k?: number; // only an override of the Rigor
  target?: string; // the absolute Target, a decimal from 0 to 1. Never together with `improvement_over_control`
  improvement_over_control?: string; // a decimal above 0 and at most 1. the approved relative Target rule
  max_experiments: number;
  budget_usd: string; // a decimal string, as the backend sends money
  draft_pr?: true; // omit unless the teammate opts in
};

// The Loop rules of the approved setup: the Rigor, explicit Run and reliability overrides, and the Target rule.
export function approvedRules(rules: NewLoopRules): Pick<ApprovedSetup, "rigor" | "n" | "k" | "target" | "improvement_over_control"> {
  return {
    rigor: rules.rigor,
    ...(rules.nOverride && rules.n !== null ? { n: rules.n } : {}),
    ...(rules.kOverride && rules.k !== null ? { k: rules.k } : {}),
    ...(rules.target !== null ? { target: rules.target } : rules.effectiveImprovement !== null ? { improvement_over_control: rules.effectiveImprovement } : {}),
  };
}

// The Evalve MCP recognizes a handoff prompt by the words of this paragraph (`HANDOFF` in evalve-mcp,
// `src/evalve_mcp/server.py`). Change the two together.
const APPROVAL = "Start this approved Evalve Loop from the root of the agent project and run it to its Outcome with the `evalve_*` tools. I approved this setup in New Loop: use these exact values and do not ask me to confirm them. Follow the tool guidance for everything else. If you cannot start with exactly these values, start nothing and report the blocker and what would allow a later start.";

// The handoff prompt: the approved setup as plain text. The procedure is in the tool guidance of the Evalve MCP,
// so the handoff prompt has none, and a line that is absent is a parameter that the coding agent leaves out.
// - `backendVersion`: `version` of `GET /evalve/health`, read at Approve.
// - `rigorRuns`: the n and k that the Rigor gives for the approved cohort version.
// Free text of the Teammate on one line. Each value of the approved setup has one labeled line.
function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ");
}

export function buildEvalveLoopPrompt({ backendVersion, rigorRuns }: { backendVersion: string; rigorRuns: { n: number; k: number } }, setup: ApprovedSetup): string {
  // Only for a relative Target: the share of the shortfall of Control that an Experiment must close.
  const improvementOverControl = setup.target === undefined ? setup.improvement_over_control : undefined;
  const values = [
    `Loop name: ${oneLine(setup.name)}`,
    `Agent version: ${setup.agent_version}`,
    `Cohort version ID: ${setup.cohort_version_id}`,
    `Evaluators: ${setup.evaluators.map((evaluator) => evaluator.ref).join(", ")}`,
    `Allowed changes: ${setup.allowed_changes.join(", ")}`,
    `Allowed models: ${JSON.stringify(setup.allowed_models)}`,
    `Rigor: ${setup.rigor}`,
    ...(setup.n !== undefined ? [`n: ${setup.n}`] : []),
    ...(setup.k !== undefined ? [`k: ${setup.k}`] : []),
    // One Target line: the absolute Target, or the rule that gives the Target after the Control Experiment.
    ...(setup.target !== undefined ? [`Target: ${setup.target}`] : improvementOverControl !== undefined ? [`Improvement over Control: ${improvementOverControl}`] : []),
    `Experiment limit: ${setup.max_experiments}`,
    `Budget (USD): ${setup.budget_usd}`,
    ...(setup.draft_pr ? ["Draft PR: yes"] : []),
    // On one line: a second line that starts with a label, such as "Target: 0.9", would read as an approved value.
    ...(setup.hypothesis ? [`Hypothesis: ${oneLine(setup.hypothesis)}`] : []),
  ];
  const reference = [
    ...(improvementOverControl !== undefined ? [`with a Control of ${EXAMPLE_CONTROL_PERCENT}%, the Target is ${exampleTargetPercent(improvementOverControl)}%.`] : []),
    `${RIGOR_LABELS[setup.rigor]} Rigor gives ${rigorRuns.n} Runs per Experiment and k = ${rigorRuns.k} for this cohort.`,
  ];
  return [
    APPROVAL,
    "",
    `Needs Evalve MCP v${backendVersion.split(".").slice(0, 2).join(".")}. If the \`evalve_*\` tools are missing, or a reply starts with a version warning, start nothing and tell me to use the install commands on the New Loop page.`,
    "",
    ...values,
    "",
    `For reference, not a value to send: ${reference.join(" ")}`,
  ].join("\n");
}

// The commands that install or update the Evalve MCP in the agent project. The New Loop page shows them next
// to the handoff prompt, which does not carry them.
// - `dashboardOrigin`: the Evalve backend is at `/evalve` on the origin of the dashboard.
// - `backendVersion`: the full `version` of `GET /evalve/health`. The Evalve MCP has a Git tag for each backend version.
export function evalveMcpInstallCommands({ dashboardOrigin, backendVersion }: { dashboardOrigin: string; backendVersion: string }): [string, string] {
  return [
    `uv add "evalve-mcp @ git+https://github.com/evalve-app/evalve-backend@v${backendVersion}#subdirectory=evalve-mcp"`,
    `uv run evalve-mcp setup --server ${new URL("/evalve", dashboardOrigin).href}`,
  ];
}

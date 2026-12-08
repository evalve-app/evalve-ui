// The handoff prompt of the New Loop page. The coding agent starts the Loop
// with the Evalve MCP, and the Evalve backend owns the Loop rules, so the
// handoff prompt has no rules.
import { exampleTargetPercent, EXAMPLE_CONTROL_PERCENT, RIGOR_LABELS, type NewLoopRules, type Rigor } from "./loopSetup";
import { reliabilityTarget } from "./loopTarget";

// The Loop parameters that a person selects on the New Loop page, with the
// field names of the Loop API. Omit the automatic n and k so that the backend
// resolves them from Rigor and cohort size.
export type LoopParameters = {
  name: string;
  agent_version: `${string}@${number}`; // backend reference for the approved version
  hypothesis?: string;
  cohort_version_id: string;
  evaluators: { ref: string }[]; // each `name@version`
  allowed_changes: ("system_prompt" | "model")[];
  rigor: Rigor;
  n?: number; // only an override of the Rigor
  k?: number; // only an override of the Rigor
  target?: string; // the absolute Target, a decimal from 0 to 1. Never together with `improvement_over_control`
  improvement_over_control?: string; // a decimal above 0 and at most 1. the approved relative Target rule
  max_experiments: number;
  budget_usd: string; // a decimal string, as the backend sends money
  draft_pr?: true; // omit unless the teammate opts in
};

// The start call carries Rigor, explicit Run and reliability overrides, and the approved Target rule.
export function loopRuleParameters(rules: NewLoopRules): Pick<LoopParameters, "rigor" | "n" | "k" | "target" | "improvement_over_control"> {
  return {
    rigor: rules.rigor,
    ...(rules.nOverride && rules.n !== null ? { n: rules.n } : {}),
    ...(rules.kOverride && rules.k !== null ? { k: rules.k } : {}),
    ...(rules.target !== null ? { target: rules.target } : rules.effectiveImprovement !== null ? { improvement_over_control: rules.effectiveImprovement } : {}),
  };
}

// - `dashboardOrigin`: the Evalve backend is at `/evalve` on the origin of the dashboard.
// - `backendVersion`: `version` of `GET /evalve/health`. The Evalve MCP has a Git tag for each backend version.
export function buildEvalveLoopPrompt({ dashboardOrigin, backendVersion, n, k }: { dashboardOrigin: string; backendVersion: string; n: number; k: number }, parameters: LoopParameters): string {
  const server = new URL("/evalve", dashboardOrigin).href;
  const modelInstructions = parameters.allowed_changes.includes("model")
    ? "Find `allowed_models` in the agent project. Confirm each model name with me before starting the Loop, even if you found it in the project."
    : "Use an empty `allowed_models` list because model changes are disabled.";
  const target = parameters.target !== undefined
    ? `Approved Target: ${reliabilityTarget(parameters.target)} (absolute).`
    : parameters.improvement_over_control !== undefined
      ? `Approved Target: close ${reliabilityTarget(parameters.improvement_over_control)} of Control's shortfall from 100%. Example: ${exampleTargetPercent(parameters.improvement_over_control)}% if Control scores ${EXAMPLE_CONTROL_PERCENT}%.`
      : null;
  return [
    "Run this Evalve Loop from the root of the agent project. Use only the `evalve_*` tools of the Evalve MCP to run it.",
    "",
    `Loop parameters (${RIGOR_LABELS[parameters.rigor]} Rigor: ${n} Runs per Experiment, reliability across ${k} ${k === 1 ? "attempt" : "attempts"})`,
    "",
    "```json",
    JSON.stringify(parameters, null, 2),
    "```",
    "",
    ...(target ? [target, "", "Pass each field of the JSON exactly as it is. Leave out absent fields. Send only the Target field shown in the JSON.", ""] : []),
    ...(!target ? ["Pass each field of the JSON exactly as it is. If `n`, `k`, `target` or `improvement_over_control` is absent, leave it out of the start call, so that the backend applies its default.", ""] : []),
    "Start with the exact approved `agent_version` in the JSON. If it is unavailable, explain why and wait for me to select and approve a replacement in New Loop before starting.",
    "Find `tool_policy`, the `params` and `connection_id` of each evaluator, and `control_estimate_usd` in this project. Ask me when one is missing or not clear.",
    modelInstructions,
    "",
    "`control_prompt` and `control_model` are optional. Check earlier traces for the same agent version and replay cases. If traces are missing or show one system-prompt and requested-model pair, start without asking or supplying either selector. The backend infers them from the Control Replays. If the traces show multiple pairs, check the agent's code or adapter for the intended pair and supply only the selector or selectors needed to identify it. If it is still unclear, ask me only for the prompt or model needed to decide.",
    "",
    "Before starting, check that `evalve_loop_start` accepts `rigor` and `improvement_over_control`. If either is missing, stop and explain that this handoff requires an Evalve MCP version with Rigor support. Do not start the Loop without `rigor`, and do not send `n`, `k` or `target` in its place. Tell me to run the two commands at the end of this prompt to update the Evalve MCP, then start you again.",
    ...(parameters.draft_pr ? [
      "",
      "Before starting, check that `evalve_loop_start` accepts `draft_pr` and `evalve_loop_record_draft_pr` is available. If the Evalve MCP is installed and either is missing, stop and explain that this handoff requires an Evalve MCP version with draft PR support. Wait for compatible tools or a new approved handoff with Create a draft PR unchecked before starting.",
    ] : []),
    "",
    "Call `evalve_loop_start` with these parameters and the values that you found. Then follow the tool descriptions: call `evalve_loop_status` each minute, and send a change with `evalve_loop_propose_experiment` when the next action is `needs_change`. When the Loop ends, report the outcome and the Winner or Best Experiment if the backend names one.",
    ...(parameters.draft_pr ? [
      "",
      "When the Loop ends `passed`, follow the draft PR instructions returned by `evalve_loop_status`. They tell you when to create one draft PR in the agent repo. Carry out those instructions without a new request from me, then report the result with `evalve_loop_record_draft_pr`.",
      "",
      "If `evalve_loop_start` refuses because the approved agent version has no recorded commit, explain that the Loop did not start. To use the same version, ask me to open New Loop again, leave Create a draft PR unchecked, and approve the updated setup. I can apply the winning change myself if the Loop passes. If I still want a draft PR, explain that `evalve_agent_build` can produce a candidate version. Even if the rebuild succeeds, wait for me to select the replacement version in New Loop and approve the updated setup. Start again only with the new approved handoff.",
    ] : []),
    "",
    "If the `evalve_*` tools are missing, stop and tell me to run these two commands in this project. Then I set `KITARU_API_KEY` and start you again.",
    "",
    "```sh",
    `uv add "evalve-mcp @ git+https://github.com/evalve-app/evalve-backend@v${backendVersion}#subdirectory=evalve-mcp"`,
    `uv run evalve-mcp setup --server ${server}`,
    "```",
  ].join("\n");
}

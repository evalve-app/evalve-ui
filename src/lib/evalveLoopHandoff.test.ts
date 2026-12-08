import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildEvalveLoopPrompt, loopRuleParameters, type LoopParameters } from "./evalveLoopHandoff";
import { newLoopRules } from "./loopSetup";

describe("buildEvalveLoopPrompt", () => {
  const parameters: LoopParameters = {
    name: "Refund policy pilot",
    agent_version: "00000000-0000-4000-8000-000000000004@4",
    hypothesis: "The agent reads the 30-day window as exclusive.",
    cohort_version_id: "00000000-0000-4000-8000-000000000001",
    evaluators: [{ ref: "refund_policy@3" }],
    allowed_changes: ["system_prompt", "model"],
    rigor: "medium",
    max_experiments: 6,
    budget_usd: "1.25",
  };
  const context = { dashboardOrigin: "https://dashboard.example.com", backendVersion: "0.2.2", n: 5, k: 2 };
  const prompt = buildEvalveLoopPrompt(context, parameters);
  const block = (language: string, handoff = prompt) => handoff.split("```" + language + "\n")[1]?.split("\n```")[0];

  it("carries the Loop parameters as one JSON block with the field names of the Loop API", () => {
    expect(JSON.parse(block("json") ?? "null")).toEqual(parameters);
    expect(prompt.match(/```json/g)).toHaveLength(1);
    expect(prompt).toContain("Loop parameters (Medium Rigor: 5 Runs per Experiment, reliability across 2 attempts)");
    expect(prompt).toContain("Pass each field of the JSON exactly as it is.");
    expect(prompt).toContain("If `n`, `k`, `target` or `improvement_over_control` is absent, leave it out of the start call");
    expect(prompt).not.toContain("default of 1");
    for (const removed of ["required_consecutive_greens", "max_runs", "max_attempts"]) expect(prompt).not.toContain(removed);
  });

  it("stops before the start when the installed Evalve MCP cannot send the Rigor", () => {
    const check = "Before starting, check that `evalve_loop_start` accepts `rigor` and `improvement_over_control`.";
    expect(prompt).toContain(check);
    expect(prompt.indexOf(check)).toBeLessThan(prompt.indexOf("Call `evalve_loop_start` with these parameters"));
    expect(prompt).toContain("If either is missing, stop and explain that this handoff requires an Evalve MCP version with Rigor support.");
    expect(prompt).toContain("Do not start the Loop without `rigor`, and do not send `n`, `k` or `target` in its place.");
    expect(prompt).toContain("Tell me to run the two commands at the end of this prompt to update the Evalve MCP, then start you again.");
  });

  it("pins the approved version and requires approval for a replacement", () => {
    expect(JSON.parse(block("json")!).agent_version).toBe(parameters.agent_version);
    expect(prompt).toContain("wait for me to select and approve a replacement");
  });

  it("keeps the unchecked prompt byte-for-byte identical to the SC-703 handoff", () => {
    // Captured with the same context and parameters for SC-703, which added the Rigor.
    const approvedHandoff = readFileSync(new URL("./__fixtures__/sc-703-loop-handoff.txt", import.meta.url), "utf8");
    expect(prompt).toBe(approvedHandoff);
  });

  it("sends the draft PR opt-in and delegates creation and reporting to the coding agent", () => {
    const optedIn = buildEvalveLoopPrompt(context, { ...parameters, draft_pr: true });
    expect(JSON.parse(block("json", optedIn) ?? "null")).toEqual({ ...parameters, draft_pr: true });
    expect(optedIn).toContain("When the Loop ends `passed`, follow the draft PR instructions returned by `evalve_loop_status`.");
    expect(optedIn).toContain("create one draft PR in the agent repo");
    expect(optedIn).toContain("without a new request from me, then report the result with `evalve_loop_record_draft_pr`");
  });

  it("requires a compatible MCP or a new approved handoff before an opted-in start", () => {
    const optedIn = buildEvalveLoopPrompt(context, { ...parameters, draft_pr: true });
    const check = "Before starting, check that `evalve_loop_start` accepts `draft_pr` and `evalve_loop_record_draft_pr` is available.";
    expect(optedIn).toContain(check);
    expect(optedIn.indexOf(check)).toBeLessThan(optedIn.indexOf("Call `evalve_loop_start` with these parameters"));
    expect(optedIn).toContain("If the Evalve MCP is installed and either is missing, stop");
    expect(optedIn).toContain("Wait for compatible tools or a new approved handoff with Create a draft PR unchecked before starting.");
  });

  it("explains the missing-commit refusal and requires an updated approved handoff before retrying", () => {
    const optedIn = buildEvalveLoopPrompt(context, { ...parameters, draft_pr: true });
    const refusal = optedIn.split("\n\n").find((paragraph) => paragraph.startsWith("If `evalve_loop_start` refuses"));
    expect(refusal).toContain("the approved agent version has no recorded commit, explain that the Loop did not start");
    expect(refusal).toContain("open New Loop again, leave Create a draft PR unchecked, and approve the updated setup");
    expect(refusal).toContain("I can apply the winning change myself if the Loop passes. If I still want a draft PR, explain that `evalve_agent_build` can produce a candidate version");
    expect(refusal).toContain("Even if the rebuild succeeds, wait for me to select the replacement version in New Loop and approve the updated setup.");
    expect(refusal).toContain("Start again only with the new approved handoff.");
  });

  it("sends explicit Overrides and leaves the optional Control selectors to the coding agent", () => {
    const override = buildEvalveLoopPrompt({ ...context, n: 4, k: 2 }, { ...parameters, n: 4, k: 2, target: "0.8055" });
    expect(JSON.parse(block("json", override) ?? "{}")).toEqual({ ...parameters, n: 4, k: 2, target: "0.8055" });
    expect(override).toContain("Medium Rigor: 4 Runs per Experiment, reliability across 2 attempts");
    expect(override).toContain("Approved Target: 80.55% (absolute).");
    expect(prompt).toContain("If traces are missing or show one system-prompt and requested-model pair, start without asking or supplying either selector.");
    expect(prompt).toContain("supply only the selector or selectors needed to identify it");
    expect(prompt).not.toContain("allow_live_tools");
  });

  it("shows the approved relative Target preview and sends the exact rule", () => {
    const handoff = buildEvalveLoopPrompt(context, { ...parameters, improvement_over_control: "0.75" });
    expect(handoff).toContain("Approved Target: close 75% of Control's shortfall from 100%. Example: 90% if Control scores 60%.");
    expect(JSON.parse(block("json", handoff)!)).toEqual({ ...parameters, improvement_over_control: "0.75" });
  });

  it("requires confirmation of every allowed model only when models may change", () => {
    expect(prompt).toContain("Confirm each model name with me before starting the Loop");
    const promptsOnly = buildEvalveLoopPrompt(context, { ...parameters, allowed_changes: ["system_prompt"] });
    expect(promptsOnly).toContain("Use an empty `allowed_models` list");
    expect(promptsOnly).not.toContain("Confirm each model name");
  });

  it("tells the coding agent to run the Loop with the tools of the Evalve MCP only", () => {
    expect(prompt).toContain("Use only the `evalve_*` tools");
    for (const tool of ["evalve_loop_start", "evalve_loop_status", "evalve_loop_propose_experiment"]) expect(prompt).toContain(tool);
    expect(prompt).toContain("report the outcome and the Winner or Best Experiment if the backend names one");
  });

  it("has the install fallback, with the backend version and the backend URL of the dashboard", () => {
    expect(block("sh")).toBe(
      [
        'uv add "evalve-mcp @ git+https://github.com/evalve-app/evalve-backend@v0.2.2#subdirectory=evalve-mcp"',
        "uv run evalve-mcp setup --server https://dashboard.example.com/evalve",
      ].join("\n"),
    );
    expect(prompt).toContain("If the `evalve_*` tools are missing, stop");
    expect(prompt).toContain("`KITARU_API_KEY`");
  });

  it("has no Loop rules, no download of the hosted runner and no Kitaru server URL", () => {
    for (const absent of ["green", "consecutive green", "retry", "loop.py", "skills/evalve-loop", "sha256", "SKILL.md", "server_url", "urlopen", "python3"]) {
      expect(prompt).not.toContain(absent);
    }
  });

  it("leaves out an absent hypothesis", () => {
    const { hypothesis: _absent, ...rest } = parameters;
    const short = buildEvalveLoopPrompt({ ...context, dashboardOrigin: "http://localhost:5173", backendVersion: "0.2.1" }, rest);
    expect(short).not.toContain("hypothesis");
    expect(short).toContain("--server http://localhost:5173/evalve");
    expect(short).toContain("@v0.2.1#");
  });
});

describe("loopRuleParameters", () => {
  const values: Parameters<typeof newLoopRules>[0] = { rigor: "medium", n: "", k: "", improvement: "", target: "", maxExperiments: "6", budget: 5 };
  const sent = (change: Partial<Parameters<typeof newLoopRules>[0]> = {}) => loopRuleParameters(newLoopRules({ ...values, ...change }, 20));

  it.each([["low", "0.5"], ["medium", "0.75"], ["high", "0.9"]] as const)(
    "sends the %s Target rule by default",
    (rigor, share) => expect(sent({ rigor })).toEqual({ rigor, improvement_over_control: share }),
  );

  it("keeps the High Target rule when the Teammate lowers Runs", () => {
    expect(sent({ rigor: "high", n: "4" })).toEqual({ rigor: "high", n: 4, improvement_over_control: "0.9" });
  });

  it("sends n and k only when the Teammate overrides them", () => {
    expect(sent({ n: "7", k: "1" })).toEqual({ rigor: "medium", n: 7, k: 1, improvement_over_control: "0.75" });
    expect(sent({ k: "1" })).toEqual({ rigor: "medium", k: 1, improvement_over_control: "0.75" });
  });

  it("sends an absolute Target with no Improvement over Control", () => {
    expect(sent({ target: "90" })).toEqual({ rigor: "medium", target: "0.90" });
  });

  it("sends the Improvement over Control that the Teammate enters, as a share of 1", () => {
    expect(sent({ improvement: "40" })).toEqual({ rigor: "medium", improvement_over_control: "0.4" });
  });
});

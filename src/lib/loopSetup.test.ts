import { describe, expect, it } from "vitest";
import { cohortVersionText, findSetupCohort, newLoopRules, parseTarget, setupFields } from "./loopSetup";
import { parseEvalveLoop, parseSettings } from "./loops";

const cohort = { name: "Refund requests", version: "v3", caseCount: 23 };

describe("setupFields", () => {
  it("shows the setup that the runner wrote for a new loop", () => {
    const description =
      'Round 0: Unchanged baseline Hypothesis: The agent reads the window as exclusive.\nEvalve loop: {"schema_version":1,"loop_id":"loop-id","lap":0,"name":"Day-30 refunds","cohort_version_id":"cv","required_consecutive_greens":2,"max_attempts":10,"budget_usd":"5.00","allowed_changes":["system_prompt","model"],"allowed_models":[],"agent_version_id":"av","evaluators":["refund-policy@3","kitaru/tool-error@1"]}';
    const fields = setupFields({
      slug: "day-30-refunds",
      hypothesis: "The agent reads the window as exclusive.",
      evalve: parseEvalveLoop(description)!.setup,
      settings: null,
      cohort,
    });
    expect(fields).toEqual({
      name: "Day-30 refunds",
      hypothesis: "The agent reads the window as exclusive.",
      cohort: "Refund requests · v3 (23 cases)",
      gatingEvaluators: ["refund-policy@3", "kitaru/tool-error@1"],
      changes: ["System prompt", "Model"],
      greenRuns: "2",
      maxRuns: "10",
      budget: "$5.00",
    });
  });

  it("shows the fields that a loop of the old skill carries, and a dash for the others", () => {
    const settings = parseSettings(
      'Round 0: Unchanged baseline\nLoop settings: {"name":"Day-30 refunds","criteria":{"trials_per_round":5,"k":3,"max_rounds":4,"budget_usd":1.5},"allowed_changes":["system_prompt"],"allowed_models":[],"gate_evaluators":["support-desk-action-correct"]}',
    );
    expect(setupFields({ slug: "day-30-refunds", hypothesis: "", evalve: null, settings, cohort: { ...cohort, caseCount: 1 } })).toEqual({
      name: "Day-30 refunds",
      hypothesis: "—",
      cohort: "Refund requests · v3 (1 case)",
      gatingEvaluators: ["support-desk-action-correct"],
      changes: ["System prompt"],
      greenRuns: "—",
      maxRuns: "—",
      budget: "$1.50",
    });
  });

  it("never shows a default value of the old rules", () => {
    // The reader fills the rules that the line does not carry with defaults. None of them is a card field.
    const settings = parseSettings('Loop settings: {"name":"Day-30 refunds","criteria":{}}');
    expect(setupFields({ slug: "day-30-refunds", hypothesis: "", evalve: null, settings, cohort: null })).toMatchObject({
      gatingEvaluators: ["—"],
      changes: ["—"],
      greenRuns: "—",
      maxRuns: "—",
      budget: "—",
    });
  });

  it("shows the name of the experiments and a dash in each other field for a loop with no settings", () => {
    expect(setupFields({ slug: "support-desk-demo", hypothesis: "", evalve: null, settings: null, cohort: null })).toEqual({
      name: "support-desk-demo",
      hypothesis: "—",
      cohort: "—",
      gatingEvaluators: ["—"],
      changes: ["—"],
      greenRuns: "—",
      maxRuns: "—",
      budget: "—",
    });
  });

  it("shows a dash for a field that the line of a new loop does not carry", () => {
    const evalve = parseEvalveLoop('Evalve loop: {"schema_version":1,"loop_id":"loop-id","lap":0,"required_consecutive_greens":1}')!.setup;
    expect(setupFields({ slug: "day-30-refunds", hypothesis: "", evalve, settings: null, cohort: null })).toMatchObject({
      name: "day-30-refunds",
      gatingEvaluators: ["—"],
      changes: ["—"],
      greenRuns: "1",
      maxRuns: "—",
      budget: "—",
    });
  });
  it("shows the rules of a backend Loop, with the target as two decimals", () => {
    const evalve = { name: "Refunds", cohortVersionId: "cv", agentVersionId: null, evaluators: [], allowedChanges: [], allowedModels: [], requiredGreens: null, maxAttempts: null, n: 5, k: 3, maxExperiments: 4, budgetUsd: "5" };
    expect(setupFields({ slug: "refunds", hypothesis: "", evalve: { ...evalve, target: "0.8250" }, settings: null, cohort: null }).rules).toEqual({ n: "5", k: "3", target: "0.83", maxExperiments: "4" });
    expect(setupFields({ slug: "refunds", hypothesis: "", evalve: { ...evalve, target: "1" }, settings: null, cohort: null }).rules?.target).toBe("1.00");
    expect(setupFields({ slug: "refunds", hypothesis: "", evalve: { ...evalve, target: null }, settings: null, cohort: null }).rules?.target).toBe("Not set");
  });
});

describe("findSetupCohort", () => {
  const cohorts = [{ id: "c-1", name: "Refund requests" }, { id: "c-2", name: "Late fees" }];
  const versionsByCohort = {
    "c-1": [{ id: "cv-1", version: 1, session_count: 20 }, { id: "cv-3", version: 3, display_version: "2026-11", session_count: 23 }],
    "c-2": undefined, // the versions of this cohort did not load
  };

  it("finds the cohort and the version that the loop replays", () => {
    expect(findSetupCohort(cohorts, versionsByCohort, "cv-1")).toEqual({ name: "Refund requests", version: "v1", caseCount: 20 });
    expect(findSetupCohort(cohorts, versionsByCohort, "cv-3")).toEqual({ name: "Refund requests", version: "2026-11", caseCount: 23 });
  });

  it("finds nothing for a version that no loaded cohort has, and for a loop with no cohort version", () => {
    expect(findSetupCohort(cohorts, versionsByCohort, "cv-9")).toBeNull();
    expect(findSetupCohort(cohorts, versionsByCohort, null)).toBeNull();
  });
});

describe("newLoopRules", () => {
  const defaults = { n: "", k: "", target: "", maxExperiments: "6", budget: 5 };

  it.each([[2, 10, 130n], [9, 10, 130n], [10, 5, 65n], [50, 5, 65n], [51, 3, 39n]])("previews automatic Runs for a cohort with %i cases", (caseCount, n, maxCompleteRuns) => {
    const rules = newLoopRules(defaults, caseCount);
    expect(rules).toMatchObject({ n, k: 3, target: "1.00", maxExperiments: 6, maxCompleteRuns, nOverride: false, kOverride: false });
    expect(Object.values(rules.errors).filter(Boolean)).toEqual([]);
  });

  it("updates workload for a custom Run count and Experiment limit", () => {
    expect(newLoopRules({ ...defaults, n: "4", k: "2", target: "0.821", maxExperiments: "2" }, 20)).toMatchObject({
      defaultN: 5, n: 4, k: 2, target: "0.83", maxExperiments: 2, maxCompleteRuns: 20n, nOverride: true, kOverride: true,
    });
  });

  it("lets the Teammate resolve a mismatch, even if it comes from switching cohorts", () => {
    expect(newLoopRules({ ...defaults, n: "2" }, 20).errors.compatibility).toBe("Choose at least 3 Runs per Experiment, or lower the number of reliability attempts.");
    const customK = { ...defaults, k: "4" };
    expect(newLoopRules(customK, 50).errors.compatibility).toBeNull();
    expect(newLoopRules(customK, 51)).toMatchObject({
      n: 3, k: 4, errors: { compatibility: "Choose at least 4 Runs per Experiment, or lower the number of reliability attempts." },
    });
    expect(newLoopRules({ ...customK, n: "4" }, 51).errors.compatibility).toBeNull();
  });

  it("does not assume a Run count before choosing a cohort or a limit", () => {
    expect(newLoopRules(defaults, null)).toMatchObject({ n: null, maxCompleteRuns: null });
    expect(newLoopRules({ ...defaults, maxExperiments: "" }, 20)).toMatchObject({
      maxExperiments: null, maxCompleteRuns: null, errors: { maxExperiments: expect.any(String) },
    });
  });

  it("rejects invalid overrides and a zero budget without substituting defaults", () => {
    expect(newLoopRules({ ...defaults, n: "2.5", k: "0", target: "80%", budget: 0 }, 20)).toMatchObject({
      n: null, k: null, target: null,
      errors: { n: expect.any(String), k: expect.any(String), target: expect.any(String), budget: "Enter a Loop budget above 0 USD." },
    });
  });
});

describe("cohortVersionText", () => {
  it("names the cohort, the version and the number of cases", () => {
    expect(cohortVersionText({ name: "Refund requests", version: "v3", caseCount: 23 })).toBe("Refund requests · v3 (23 cases)");
    expect(cohortVersionText({ name: "Late fees", version: "2026-11", caseCount: 1 })).toBe("Late fees · 2026-11 (1 case)");
  });
});

describe("the target input", () => {
  it.each([["0.82", "0.82"], ["0.821", "0.83"], ["0.999", "1.00"], ["0.8200001", "0.83"], [" 0.5 ", "0.50"], ["1", "1.00"], ["1.000", "1.00"], ["0", "0.00"]])("rounds %s up to the target %s", (value, target) => {
    expect(parseTarget(value)).toEqual({ target, error: null });
  });

  it.each(["1.01", "1.001", "80", "100"])("rejects %s, a value above 1", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter a target between 0 and 1." });
  });

  it.each(["80%", "0.8%", "80.55%"])("rejects the percentage %s", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter the target as a decimal between 0 and 1, such as 0.85." });
  });

  it.each(["", " ", "NaN", "Infinity", "1e-1", "-0.5", "0,5", "0.8.1"])("rejects invalid input %s", (value) => {
    expect(parseTarget(value).target).toBeNull();
  });
});

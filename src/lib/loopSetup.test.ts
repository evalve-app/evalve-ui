import { describe, expect, it } from "vitest";
import { cohortVersionText, draftPrAvailability, findSetupCohort, newLoopRules, parseTarget, rigorRuns, rulesSummary, savedRigorText, savedTargetText, setupFields, updateLoopChangeOptions, type LoopChangeOptions } from "./loopSetup";
import { parseEvalveLoop, parseSettings } from "./loops";

const cohort = { name: "Refund requests", version: "v3", caseCount: 23 };

describe("draft PR opt-in", () => {
  const setup: LoopChangeOptions = { changes: ["system_prompt", "model"], draftPr: false };

  it("clears consent when System prompt is removed and requires a fresh opt-in when it returns", () => {
    const optedIn = updateLoopChangeOptions(setup, { draftPr: true }, false);
    expect(optedIn.draftPr).toBe(true);

    const modelOnly = updateLoopChangeOptions(optedIn, { changes: ["model"] }, false);
    expect(modelOnly.draftPr).toBe(false);
    expect(draftPrAvailability(modelOnly.changes)).toEqual({ disabled: true, needsSystemPrompt: true });
    expect(updateLoopChangeOptions(modelOnly, { draftPr: true }, false).draftPr).toBe(false);

    const restored = updateLoopChangeOptions(modelOnly, { changes: ["model", "system_prompt"] }, false);
    expect(restored).toEqual({ changes: ["model", "system_prompt"], draftPr: false });
    expect(draftPrAvailability(restored.changes)).toEqual({ disabled: false, needsSystemPrompt: false });
  });

  it("keeps consent when only Model is removed", () => {
    const optedIn = updateLoopChangeOptions(setup, { draftPr: true }, false);
    expect(updateLoopChangeOptions(optedIn, { changes: ["system_prompt"] }, false)).toEqual({ changes: ["system_prompt"], draftPr: true });
  });

  it("disables the checkbox and preserves the approved choice until the setup is unlocked", () => {
    const optedIn = updateLoopChangeOptions(setup, { draftPr: true }, false);
    expect(draftPrAvailability(optedIn.changes, true)).toEqual({ disabled: true, needsSystemPrompt: false });
    expect(updateLoopChangeOptions(optedIn, { draftPr: false, changes: ["model"] }, true)).toBe(optedIn);
    expect(updateLoopChangeOptions(setup, { draftPr: true }, true)).toBe(setup);
    expect(updateLoopChangeOptions(optedIn, { draftPr: false }, false).draftPr).toBe(false);
  });
});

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

describe("rigorRuns", () => {
  // The backend's table (`rigor_runs` in evalve-backend's loop_rules.py).
  it.each([
    [5, "low", 3, 1], [5, "medium", 5, 2], [5, "high", 10, 3],
    [30, "low", 2, 1], [30, "medium", 4, 2], [30, "high", 6, 3],
    [80, "low", 2, 1], [80, "medium", 3, 2], [80, "high", 5, 3],
  ] as const)("gives a cohort of %i cases at %s Rigor %i Runs and k %i", (caseCount, rigor, n, k) => {
    expect(rigorRuns(rigor, caseCount)).toEqual({ n, k });
  });

  it.each([[9, 5], [10, 4], [50, 4], [51, 3]])("puts the boundary of %i cases in the right row", (caseCount, n) => {
    expect(rigorRuns("medium", caseCount).n).toBe(n);
  });
});

describe("newLoopRules", () => {
  const defaults = { rigor: "medium" as const, n: "", k: "", improvement: "", target: "", maxExperiments: "6", budget: 5 };
  const problems = (rules: ReturnType<typeof newLoopRules>) => Object.values(rules.errors).filter(Boolean);

  it.each([["low", 2, 1, 26n], ["medium", 4, 2, 52n], ["high", 6, 3, 78n]] as const)("takes n and k from %s Rigor", (rigor, n, k, maxCompleteRuns) => {
    const rules = newLoopRules({ ...defaults, rigor }, 20);
    expect(rules).toMatchObject({ rigorN: n, rigorK: k, n, k, nOverride: false, kOverride: false, maxExperiments: 6, maxCompleteRuns });
    expect(problems(rules)).toEqual([]);
  });

  it("asks an Experiment to close 75% of the Control Experiment's shortfall when the Teammate gives no Target", () => {
    expect(newLoopRules(defaults, 20)).toMatchObject({ target: null, improvementEntered: null, effectiveImprovement: "0.75" });
  });

  it("keeps the n and k that the Teammate overrides, and previews the Rigor values beside them", () => {
    expect(newLoopRules({ ...defaults, n: "7", k: "1" }, 20)).toMatchObject({ rigorN: 4, rigorK: 2, n: 7, k: 1, nOverride: true, kOverride: true, maxCompleteRuns: 91n });
    expect(newLoopRules({ ...defaults, rigor: "high", k: "4" }, 20)).toMatchObject({ n: 6, k: 4, nOverride: false, kOverride: true });
  });

  it("refuses a k above n, even one that comes from a change of Rigor or cohort", () => {
    const message = "Choose at least 3 Runs per Experiment, or lower the number of reliability attempts.";
    expect(newLoopRules({ ...defaults, n: "1" }, 20).errors.compatibility).toBe("Choose at least 2 Runs per Experiment, or lower the number of reliability attempts.");
    expect(newLoopRules({ ...defaults, k: "3" }, 80)).toMatchObject({ n: 3, k: 3, errors: { compatibility: null } });
    expect(newLoopRules({ ...defaults, rigor: "low", k: "3" }, 80)).toMatchObject({ n: 2, k: 3, errors: { compatibility: message } });
    expect(newLoopRules({ ...defaults, rigor: "low", k: "3", n: "3" }, 80).errors.compatibility).toBeNull();
  });

  it.each([["1", "0.01"], ["50", "0.5"], ["33.3", "0.333"], [" 75 ", "0.75"], ["100", "1"], ["100.000", "1"], ["1.000000000000000001", "0.01000000000000000001"]])("takes an Improvement over Control of %s percent as the share %s", (improvement, share) => {
    const rules = newLoopRules({ ...defaults, improvement }, 20);
    expect(rules).toMatchObject({ improvementEntered: share, effectiveImprovement: share, target: null });
    expect(problems(rules)).toEqual([]);
  });

  it.each(["0", "0.5", "0.99999999999999999", "100.1", "100.000000000000001", "101", "-5", "50%", "abc"])("refuses an Improvement over Control of %s", (improvement) => {
    expect(newLoopRules({ ...defaults, improvement }, 20)).toMatchObject({
      improvementEntered: null, errors: { improvement: "Enter an Improvement over Control from 1 to 100." },
    });
  });

  it("has no Improvement over Control to use while the one entered is not valid", () => {
    expect(newLoopRules({ ...defaults, improvement: "0" }, 20)).toMatchObject({ improvementEntered: null, effectiveImprovement: null });
  });

  it("uses an absolute Target in place of the rule", () => {
    expect(newLoopRules({ ...defaults, target: "82.1" }, 20)).toMatchObject({ target: "0.821", improvementEntered: null, effectiveImprovement: null });
  });

  it("refuses an Improvement over Control and an absolute Target together", () => {
    const rules = newLoopRules({ ...defaults, improvement: "40", target: "90" }, 20);
    expect(rules.errors.targetChoice).toBe("Give an Improvement over Control or an absolute Target, not both.");
    expect(problems(rules)).toHaveLength(1);
  });

  it("does not assume a Run count before choosing a cohort or a limit", () => {
    expect(newLoopRules(defaults, null)).toMatchObject({ rigorN: null, rigorK: null, n: null, k: null, maxCompleteRuns: null });
    expect(problems(newLoopRules(defaults, null))).toEqual([]);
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

describe("rulesSummary", () => {
  const values = { rigor: "medium" as const, n: "", k: "", improvement: "", target: "", maxExperiments: "6", budget: 5 };

  it("states the Runs, the k and the Improvement over Control that the Loop will use", () => {
    expect(rulesSummary(newLoopRules(values, 20))).toBe("4 Runs per Experiment · reliability across 2 attempts · close 75% of Control's shortfall from 100%");
    expect(rulesSummary(newLoopRules({ ...values, rigor: "low", improvement: "25" }, 20))).toBe("2 Runs per Experiment · reliability across 1 attempt · close 25% of Control's shortfall from 100%");
  });

  it("states an absolute Target in place of the Improvement over Control", () => {
    expect(rulesSummary(newLoopRules({ ...values, target: "82.1" }, 20))).toBe("4 Runs per Experiment · reliability across 2 attempts · target 82.1%");
  });

  it("shows a dash for a value that is not known yet or not valid", () => {
    expect(rulesSummary(newLoopRules(values, null))).toBe("— Runs per Experiment · reliability across — attempts · close 75% of Control's shortfall from 100%");
    expect(rulesSummary(newLoopRules({ ...values, improvement: "0" }, 20))).toBe("4 Runs per Experiment · reliability across 2 attempts");
    expect(rulesSummary(newLoopRules({ ...values, target: "80%" }, 20))).toBe("4 Runs per Experiment · reliability across 2 attempts");
  });
});

describe("the rules of a started Loop", () => {
  it("names the Rigor with the n and k that the Loop uses", () => {
    expect(savedRigorText({ rigor: "medium", n: 5, k: 2 }, 5)).toBe("Medium · 5 Runs · k 2");
    expect(savedRigorText({ rigor: "low", n: 2, k: 1 }, 80)).toBe("Low · 2 Runs · k 1");
  });

  it("says which of n and k the Teammate set by hand", () => {
    expect(savedRigorText({ rigor: "medium", n: 7, k: 2 }, 5)).toBe("Medium · 7 Runs · k 2 (Runs set by hand)");
    expect(savedRigorText({ rigor: "high", n: 10, k: 1 }, 5)).toBe("High · 10 Runs · k 1 (k set by hand)");
    expect(savedRigorText({ rigor: "high", n: 4, k: 4 }, 5)).toBe("High · 4 Runs · k 4 (Runs and k set by hand)");
  });

  it("makes no claim about a hand-set value while the cohort size is unknown", () => {
    expect(savedRigorText({ rigor: "medium", n: 7, k: 2 }, null)).toBe("Medium · 7 Runs · k 2");
  });

  it("has no Rigor for a Loop stored before the Rigor", () => {
    expect(savedRigorText({ n: 5, k: 3 }, 5)).toBeNull();
    expect(savedRigorText({ rigor: null, n: 5, k: 3 }, 5)).toBeNull();
  });

  it("describes a Target relative to the Control Experiment before and after the Control Experiment is scored", () => {
    expect(savedTargetText({ improvement_over_control: "0.9", effective_target: null })).toBe("Control + 90% of the shortfall, set after the Control Experiment");
    expect(savedTargetText({ improvement_over_control: "0.9", effective_target: "0.96" })).toBe("96% (Control + 90% of the shortfall)");
    expect(savedTargetText({ improvement_over_control: "0.9", effective_target: "1.00" })).toBe("100% (Control + 90% of the shortfall). Candidate and Confirmation both require a perfect score.");
    expect(savedTargetText({ improvement_over_control: "0.5", effective_target: null })).toBe("Control + 50% of the shortfall, set after the Control Experiment");
    expect(savedTargetText({ improvement_over_control: "0.5", effective_target: "0.81" })).toBe("81% (Control + 50% of the shortfall)");
    expect(savedTargetText({ improvement_over_control: "0.333", effective_target: "0.7334" })).toBe("73.34% (Control + 33.3% of the shortfall)");
  });

  it("describes an absolute Target, and the Target of a Loop stored before the Rigor", () => {
    expect(savedTargetText({ target: "0.9", improvement_over_control: null, effective_target: "0.9" })).toBe("90% (absolute)");
    expect(savedTargetText({ target: "1.0", effective_target: "1.0" })).toBe("100% (absolute)");
    expect(savedTargetText({ target: null, effective_target: null })).toBe("—");
    expect(savedTargetText({ target: null, effective_target: "0.8" })).toBe("80%");
  });
});

describe("cohortVersionText", () => {
  it("names the cohort, the version and the number of cases", () => {
    expect(cohortVersionText({ name: "Refund requests", version: "v3", caseCount: 23 })).toBe("Refund requests · v3 (23 cases)");
    expect(cohortVersionText({ name: "Late fees", version: "2026-11", caseCount: 1 })).toBe("Late fees · 2026-11 (1 case)");
  });
});

describe("the target input", () => {
  it.each([["82", "0.82"], ["82.1", "0.821"], ["99.9", "0.999"], ["82.00001", "0.8200001"], [" 50 ", "0.50"], ["100", "1.00"], ["100.000", "1.00"], ["1", "0.01"], ["0", "0.00"]])("converts %s to the exact target %s", (value, target) => {
    expect(parseTarget(value)).toEqual({ target, error: null });
  });

  it.each(["100.01", "100.001", "101"])("rejects %s, a value above 100", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter a percentage between 0 and 100." });
  });

  it.each(["80%", "0.8%", "80.55%"])("rejects the percentage %s", (value) => {
    expect(parseTarget(value)).toEqual({ target: null, error: "Enter a percentage between 0 and 100." });
  });

  it.each(["", " ", "NaN", "Infinity", "1e-1", "-0.5", "0,5", "0.8.1"])("rejects invalid input %s", (value) => {
    expect(parseTarget(value).target).toBeNull();
  });
});

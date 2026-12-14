import { describe, expect, it } from "vitest";
import type { EvalAggregate } from "../api/client";
import { combinedResults, countNotes, hasNoResults, kitaruRunLine, latestRunFailures, latestRunText, replayLimitNote, runCost, runsPollInterval, runsByExperiment, totalCost, type EvaluatorLine } from "./experimentRuns";

// A run with no Loop: the results that Kitaru gives. `null` is a case with no
// evaluation of the evaluator (No score), "nc" one with a result and no
// verdict (Not counted).
const agg = (name: string, results: (boolean | null | "nc")[], version = 1): EvalAggregate =>
  ({
    name: "targeted_fix_scope",
    evaluator_name: name,
    evaluator_version: version,
    evaluator_version_id: `${name}-v${version}`,
    data_type: "categorical",
    baseline: { count: 0 },
    result: { count: results.length },
    replays: results.map((r, i) => ({ replay_id: `p${i + 1}`, baseline: null, result: r === null ? null : r === "nc" ? { passed: null } : { passed: r } })),
  }) as EvalAggregate;

describe("combinedResults", () => {
  it("passes a case with one pass and one Not counted: the other evaluator decides", () => {
    expect(combinedResults([agg("full", [true]), agg("mini", ["nc"])])).toEqual({ passed: 1, failed: 0, notCounted: 0, noScore: 0 });
  });

  it("gives No score to a case that an evaluator wrote no result for, also next to a fail or a pass, as the Loop does", () => {
    expect(combinedResults([agg("full", [null]), agg("mini", [false])])).toEqual({ passed: 0, failed: 0, notCounted: 0, noScore: 1 });
    // The bug of the review: 2 evaluators, 3 sessions, evaluator B has no result for s3.
    expect(combinedResults([agg("A", [true, true, true]), agg("B", [true, true, null])])).toEqual({ passed: 2, failed: 0, notCounted: 0, noScore: 1 });
    expect(kitaruRunLine([agg("A", [true, true, true]), agg("B", [true, true, null])])).toMatchObject({ text: "Incomplete", detail: "1 session has no score" });
  });

  it("fails a case when one verdict is a fail, also next to a pass", () => {
    expect(combinedResults([agg("full", [true]), agg("mini", [false])]).failed).toBe(1);
  });

  it("leaves out a case with no verdict: Not counted when each evaluator gave a result, else No score", () => {
    expect(combinedResults([agg("full", ["nc", null]), agg("mini", ["nc", "nc"])])).toEqual({ passed: 0, failed: 0, notCounted: 1, noScore: 1 });
  });

  it("counts the run of the bug: 2 pass, 2 fail, 6 not counted with one evaluator", () => {
    expect(combinedResults([agg("mini", [true, true, false, false, "nc", "nc", "nc", "nc", "nc", "nc"])])).toEqual({ passed: 2, failed: 2, notCounted: 6, noScore: 0 });
  });
});

describe("countNotes", () => {
  it("names each count only above 0", () => {
    expect(countNotes({ notCounted: 7, noScore: 0 })).toEqual(["7 not counted"]);
    expect(countNotes({ notCounted: 0, noScore: 1 })).toEqual(["1 no score"]);
    expect(countNotes({ notCounted: 0, noScore: 0 })).toEqual([]);
  });
});

describe("kitaruRunLine", () => {
  it("gives the words of the Loop page and the notes", () => {
    const line = kitaruRunLine([agg("mini", [true, true, false, false, "nc", "nc", "nc", "nc", "nc", "nc"])]);
    expect([line.text, line.notes]).toEqual(["2 of 4 sessions passed", ["6 not counted"]]);
    expect(kitaruRunLine([agg("mini", [true])]).text).toBe("1 of 1 session passed");
  });

  it("says when no session has a verdict", () => {
    expect(kitaruRunLine([agg("mini", ["nc", "nc"])])).toMatchObject({ text: "No scored sessions", notes: ["2 not counted"] });
  });

  it("counts each evaluator over its cases with a verdict, as its card; 0/0 with none", () => {
    const line = kitaruRunLine([agg("mini", [true, true, false, false, "nc", "nc"]), agg("full", ["nc", "nc", "nc", "nc", "nc", "nc"])]);
    expect(line.evaluators.map((e) => [e.name, e.counts.passed, e.counts.scored])).toEqual([
      ["full", 0, 0],
      ["mini", 2, 4],
    ]);
  });

  it("lists each evaluator once, in the order of the cards, and two that share a result name apart", () => {
    const line = kitaruRunLine([agg("mini", [true]), agg("full", [true], 2)]);
    expect(line.evaluators.map((e) => e.key)).toEqual(["full-v2|targeted_fix_scope", "mini-v1|targeted_fix_scope"]);
  });

  it("is not a confirmation run", () => {
    expect(kitaruRunLine([agg("mini", [true])]).confirmation).toBe(false);
  });

  it("gives the change from the recorded sessions of an evaluator, for a run that scored them", () => {
    const scored = { ...agg("mini", [true, true, false, false]), baseline: { count: 4 } } as EvalAggregate;
    scored.replays = scored.replays!.map((r, i) => ({ ...r, baseline: { passed: i === 0 } })) as EvalAggregate["replays"];
    expect(kitaruRunLine([scored]).evaluators[0].baselinePoints).toBe(25);
    expect(kitaruRunLine([agg("mini", [true])]).evaluators[0].baselinePoints).toBeNull();
  });

  it("gives that change over the cases that this run scored, as the card does", () => {
    // 2 of 4 scored cases passed, as their recorded sessions did; 2 cases not counted.
    const some = { ...agg("mini", [true, true, false, false, "nc", "nc"]), baseline: { count: 6 } } as EvalAggregate;
    some.replays = some.replays!.map((r, i) => ({ ...r, baseline: { passed: i === 0 || i === 2 } })) as EvalAggregate["replays"];
    expect(kitaruRunLine([some]).evaluators[0].baselinePoints).toBe(0);
  });

  it("gives no change when a scored case has no verdict for its recorded session: \"1/2\" with \"±0\" would contradict", () => {
    const partial = { ...agg("mini", [true, false]), baseline: { count: 1 } } as EvalAggregate;
    partial.replays = partial.replays!.map((r, i) => ({ ...r, baseline: i === 0 ? { passed: true } : null })) as EvalAggregate["replays"];
    expect(kitaruRunLine([partial]).evaluators[0].baselinePoints).toBeNull();
  });
});

describe("kitaruRunLine: the rule of the Loop for an incomplete run", () => {
  it("says Incomplete, as the Loop page, when a session has no score", () => {
    const line = kitaruRunLine([agg("full", [true, true, null, null]), agg("mini", [true, "nc", null, null])], "completed");
    expect(line).toMatchObject({ text: "Incomplete", detail: "2 sessions have no score", notes: [] });
    expect(line.evaluators.map((e) => e.name)).toEqual(["full", "mini"]);
  });

  it("keeps the Not counted note of an incomplete run", () => {
    expect(kitaruRunLine([agg("mini", [true, "nc", null])])).toMatchObject({ text: "Incomplete", detail: "1 session has no score", notes: ["1 not counted"] });
  });

  it("says Incomplete for a run that was canceled or failed, also when each session has a score", () => {
    expect(kitaruRunLine([agg("mini", [true])], "canceled")).toMatchObject({ text: "Incomplete", detail: "The run was canceled" });
    expect(kitaruRunLine([agg("mini", [true])], "failed")).toMatchObject({ text: "Incomplete", detail: "The run failed" });
  });

  it("is complete when each session has a score and the run completed", () => {
    expect(kitaruRunLine([agg("mini", [true, false, "nc"])], "completed").text).toBe("1 of 2 sessions passed");
  });
});

describe("hasNoResults", () => {
  it("is true only for a line with no evaluator, no verdict and no note", () => {
    expect(hasNoResults(kitaruRunLine([]))).toBe(true);
    expect(hasNoResults(kitaruRunLine([agg("mini", [true])]))).toBe(false);
  });

  it("is true for a run with no result even when the run was canceled: nothing to show", () => {
    expect(hasNoResults(kitaruRunLine([], "canceled"))).toBe(true);
  });

  it("does not read the text: a line of Kitaru with the words of an empty line still has evaluators", () => {
    expect(hasNoResults(kitaruRunLine([agg("mini", ["nc"])]))).toBe(false);
  });

  it("is false for a line of the Loop with no evaluator: its summary says why", () => {
    expect(hasNoResults({ text: "Incomplete", detail: "10 sessions have no score", notes: [], confirmation: false, evaluators: [] })).toBe(false);
  });
});

describe("latestRunText", () => {
  // The run of the review: 10 sessions, 8 replays failed, the 2 others passed both evaluators.
  const run = kitaruRunLine([agg("A", [true, true, null, null, null, null, null, null, null, null]), agg("B", [true, true, null, null, null, null, null, null, null, null])]);

  it("says Incomplete, not passed, for an incomplete run with no fails", () => {
    expect(run.text).toBe("Incomplete");
    expect(latestRunText(run)).toBe("Latest run incomplete · 8 sessions have no score");
  });

  it("names the real fails first, also of an incomplete run", () => {
    const failing = kitaruRunLine([agg("A", [false, true, null]), agg("B", [true, true, null])]);
    expect(latestRunText(failing)).toBe("Latest run failed: A 1");
  });

  it("says passed for a complete run with no fails", () => {
    expect(latestRunText(kitaruRunLine([agg("A", [true, true]), agg("B", [true, true])]))).toBe("Latest run passed all 2 evaluators");
  });
});

describe("latestRunFailures", () => {
  const line = (name: string, passed: number, failed: number): EvaluatorLine => ({ key: name, name, baselinePoints: null, counts: { total: passed + failed, scored: passed + failed, passed, failed, notCounted: 0, noScore: 0 } });

  it("names the evaluators with real fails, most fails first", () => {
    expect(latestRunFailures([line("a", 3, 1), line("b", 1, 2), line("c", 4, 0)])).toBe("Latest run failed: b 2 · a 1");
  });

  it("names three and then the number of others", () => {
    expect(latestRunFailures(["a", "b", "c", "d", "e"].map((n) => line(n, 0, 1)))).toBe("Latest run failed: a 1 · b 1 · c 1 · +2 more");
  });

  it("says when the evaluators with a verdict passed every case", () => {
    expect(latestRunFailures([line("a", 2, 0), line("b", 0, 0)])).toBe("Latest run passed the evaluator");
    expect(latestRunFailures([line("a", 2, 0), line("b", 1, 0)])).toBe("Latest run passed all 2 evaluators");
  });

  it("is null when no evaluator gave a verdict", () => {
    expect(latestRunFailures([line("a", 0, 0)])).toBeNull();
    expect(latestRunFailures([])).toBeNull();
  });
});

describe("runsByExperiment", () => {
  it("groups the runs by experiment, oldest run first", () => {
    const runs = [
      { experiment_id: "a", number: 3 },
      { experiment_id: "b", number: 1 },
      { experiment_id: "a", number: 1 },
      { experiment_id: "a", number: 2 },
    ];
    const grouped = runsByExperiment(runs);
    expect(grouped.get("a")?.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(grouped.get("b")?.map((r) => r.number)).toEqual([1]);
    expect(grouped.get("c")).toBeUndefined();
  });
});

describe("runCost and totalCost", () => {
  it("adds the cost of the sessions", () => {
    expect(Number(runCost([{ cost: "0.00062918" }, { cost: "0.00040000" }, { cost: null }]))).toBeCloseTo(0.00102918, 10);
  });

  it("is null when no session has a cost", () => {
    expect(runCost([{ cost: null }, {}])).toBeNull();
    expect(runCost([])).toBeNull();
  });

  it("leaves out a cost that is not a number", () => {
    expect(runCost([{ cost: "0.5" }, { cost: "unknown" }])).toBe("0.5");
  });

  it("adds the cost of the runs of an experiment", () => {
    expect(Number(totalCost(["0.046", "0.0452", null, undefined]))).toBeCloseTo(0.0912, 10);
    expect(totalCost([null, undefined])).toBeNull();
  });
});

describe("replayLimitNote", () => {
  it("is null for a run within the limit", () => {
    expect(replayLimitNote(103, 103)).toBeNull();
    expect(replayLimitNote(999, 999)).toBeNull();
    expect(replayLimitNote(101, 103)).toBeNull();
    expect(replayLimitNote(50, undefined)).toBeNull();
  });

  it("says how many of the cases the results are of, for a run over the limit", () => {
    expect(replayLimitNote(999, 1000)).toBe("Results for 999 of 1,000 cases");
    expect(replayLimitNote(1049, 2500)).toBe("Results for 1,049 of 2,500 cases");
  });
});

describe("runsPollInterval", () => {
  it("polls while a run runs, and while a Loop of the list runs, also with every known run finished", () => {
    expect(runsPollInterval(false, [{ status: "running" }])).toBe(3000);
    expect(runsPollInterval(true, [{ status: "completed" }])).toBe(3000);
    expect(runsPollInterval(true, undefined)).toBe(3000);
  });

  it("stops with no run running and no Loop running", () => {
    expect(runsPollInterval(false, [{ status: "completed" }, { status: "failed" }])).toBe(false);
    expect(runsPollInterval(false, undefined)).toBe(false);
  });
});

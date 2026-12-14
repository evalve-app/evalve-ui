import { describe, expect, it } from "vitest";
import type { EvalAggregate } from "../api/client";
import { baselineComparison, baselineNote, cardHeading, CASE_STATE_LABEL, caseState, countStates, hasBaseline, passCounts, scoreText, sortCards } from "./experiments";

const value = (passed: boolean) => ({ passed });
const aggregate = (over: Partial<EvalAggregate>): EvalAggregate =>
  ({ name: "scope_handling", data_type: "categorical", baseline: { count: 0 }, result: { count: 0 }, replays: [], ...over }) as EvalAggregate;

describe("passCounts", () => {
  const notCounted = { passed: null, value: "unscored" };
  const results = (...list: (boolean | typeof notCounted | null)[]) =>
    list.map((r, i) => ({ replay_id: `p${i + 1}`, baseline: null, result: typeof r === "boolean" ? value(r) : r })) as EvalAggregate["replays"];

  it("counts the cases of an evaluator that gives a verdict for each session as before", () => {
    const replays = [
      { replay_id: "p1", baseline: value(false), result: value(true) },
      { replay_id: "p2", baseline: value(true), result: value(true) },
      { replay_id: "p3", baseline: value(false), result: value(false) },
    ] as EvalAggregate["replays"];
    expect(passCounts(aggregate({ replays }))).toEqual({ total: 3, scored: 3, passed: 2, failed: 1, notCounted: 0, noScore: 0, baselinePassed: 1 });
  });

  // studybot-targeted-fix-scope-mini v1 in run #2 of experiment 01a2671c.
  it("counts a result with no verdict as not counted, out of the score", () => {
    const replays = results(true, true, false, false, notCounted, notCounted, notCounted, notCounted, notCounted, notCounted);
    expect(passCounts(aggregate({ replays }))).toEqual({ total: 10, scored: 4, passed: 2, failed: 2, notCounted: 6, noScore: 0, baselinePassed: 0 });
  });

  it("scores nothing when no case has a verdict", () => {
    expect(passCounts(aggregate({ replays: results(notCounted, notCounted) }))).toEqual({ total: 2, scored: 0, passed: 0, failed: 0, notCounted: 2, noScore: 0, baselinePassed: 0 });
  });

  it("counts a case with no evaluation as no score, not as a fail", () => {
    expect(passCounts(aggregate({ replays: results(true, false, notCounted, null) }))).toEqual({ total: 4, scored: 2, passed: 1, failed: 1, notCounted: 1, noScore: 1, baselinePassed: 0 });
  });

  it("counts the list, not the totals of the server", () => {
    const agg = aggregate({ result: { count: 103, pass_rate: 1 }, replays: results(true, false) });
    expect(passCounts(agg)).toEqual({ total: 2, scored: 2, passed: 1, failed: 1, notCounted: 0, noScore: 0, baselinePassed: 0 });
  });

  it("gives zero for an aggregate with no replay", () => {
    expect(passCounts(aggregate({}))).toEqual({ total: 0, scored: 0, passed: 0, failed: 0, notCounted: 0, noScore: 0, baselinePassed: 0 });
  });
});

describe("caseState", () => {
  it("gives each case one of four states, with the words of the Loop page", () => {
    const states = [value(true), value(false), { passed: null, value: "unscored" }, null, undefined].map(caseState);
    expect(states).toEqual(["pass", "fail", "not-counted", "no-score", "no-score"]);
    expect(states.map((s) => CASE_STATE_LABEL[s])).toEqual(["Pass", "Fail", "Not counted", "No score", "No score"]);
  });
});

describe("countStates", () => {
  // studybot-targeted-fix-scope-mini v1 in run #4 of evalve-6566fe7d-…-exp-0, as the Loop counts it.
  it("counts each state of a list of squares, and scores the pass and fail ones", () => {
    const squares = ["not-counted", "not-counted", "not-counted", "pass", "pass", "not-counted", "not-counted", "fail", "not-counted", "not-counted"] as const;
    expect(countStates([...squares])).toEqual({ total: 10, scored: 3, passed: 2, failed: 1, notCounted: 7, noScore: 0 });
  });

  it("gives zero for no square", () => {
    expect(countStates([])).toEqual({ total: 0, scored: 0, passed: 0, failed: 0, notCounted: 0, noScore: 0 });
  });
});

describe("cardHeading", () => {
  it("names the evaluator, with the result name and the version below it", () => {
    const agg = aggregate({ name: "targeted_fix_scope", evaluator_name: "studybot-targeted-fix-scope-mini", evaluator_version: 1 });
    expect(cardHeading(agg)).toEqual({ title: "studybot-targeted-fix-scope-mini", sub: "targeted_fix_scope · v1" });
  });

  it("gives the version as ? when the server does not say it", () => {
    expect(cardHeading(aggregate({ evaluator_name: "scope-handling", evaluator_version: null })).sub).toBe("scope_handling · v?");
  });

  it("names the result when there is no evaluator name, as before", () => {
    expect(cardHeading(aggregate({ evaluator_name: null }))).toEqual({ title: "scope_handling", sub: "Evaluator" });
  });
});

describe("scoreText", () => {
  const counts = (passed: number, failed: number) => ({ passed, scored: passed + failed });

  it("gives the passed cases over the scored ones, and the share that passed", () => {
    expect(scoreText(counts(2, 2))).toEqual({ value: "2/4", detail: "50% passed" });
    expect(scoreText(counts(2, 0))).toEqual({ value: "2/2", detail: "100% passed" });
    expect(scoreText(counts(1, 2))).toEqual({ value: "1/3", detail: "33% passed" });
  });

  it("says that no session was scored, with no percentage, when no case has a verdict", () => {
    expect(scoreText(counts(0, 0))).toEqual({ value: "0/0", detail: "No scored sessions" });
  });
});

describe("sortCards", () => {
  it("orders the cards by evaluator name, then result name, then version", () => {
    const cards = [
      aggregate({ name: "tone", evaluator_name: "b-eval", evaluator_version: 1 }),
      aggregate({ name: "x", evaluator_name: null }),
      aggregate({ name: "scope", evaluator_name: "b-eval", evaluator_version: 2 }),
      aggregate({ name: "scope", evaluator_name: "b-eval", evaluator_version: 1 }),
      aggregate({ name: "scope", evaluator_name: "a-eval", evaluator_version: 1 }),
    ];
    expect(sortCards(cards).map((a) => `${a.evaluator_name ?? a.name}/${a.name}/${a.evaluator_version ?? ""}`)).toEqual(["a-eval/scope/1", "b-eval/scope/1", "b-eval/scope/2", "b-eval/tone/1", "x/x/"]);
  });

  it("does not change the list it gets", () => {
    const cards = [aggregate({ evaluator_name: "b" }), aggregate({ evaluator_name: "a" })];
    sortCards(cards);
    expect(cards.map((a) => a.evaluator_name)).toEqual(["b", "a"]);
  });
});

describe("hasBaseline and baselineNote", () => {
  it("has a baseline when the server counts scores of recorded sessions", () => {
    const agg = aggregate({ baseline: { count: 16, pass_rate: 0.5 } });
    expect(hasBaseline(agg)).toBe(true);
    expect(baselineNote(agg)).toBeNull();
  });

  it("has a baseline when a listed replay has a score for its recorded session", () => {
    const agg = aggregate({ replays: [{ replay_id: "p1", baseline: value(false), result: value(true) }] as EvalAggregate["replays"] });
    expect(hasBaseline(agg)).toBe(true);
  });

  it("has none for a Run that a Loop started, and says so", () => {
    const agg = aggregate({ result: { count: 2, pass_rate: 1 }, replays: [{ replay_id: "p1", baseline: null, result: value(true) }] as EvalAggregate["replays"] });
    expect(hasBaseline(agg)).toBe(false);
    expect(baselineNote(agg)).toBe("The recorded sessions have no score in this run, so there is no baseline to compare with.");
  });
});

describe("baselineComparison", () => {
  const notCounted = { passed: null, value: "unscored" };
  const pair = (i: number, baseline: boolean | null, result: boolean | null | typeof notCounted) => ({ replay_id: `p${i}`, baseline: baseline == null ? null : value(baseline), result: typeof result === "boolean" ? value(result) : result });

  it("compares the same cases: the cases that this run scored, not all of them", () => {
    // Recorded: 3 of 10 passed. This run scored 4 cases and passed 2; the
    // recorded sessions of those 4 passed 2 too. It was "30% → 50%, -10 pts".
    const replays = [
      pair(1, true, true),
      pair(2, true, false),
      pair(3, false, true),
      pair(4, false, false),
      pair(5, true, notCounted),
      pair(6, false, notCounted),
      pair(7, false, notCounted),
      pair(8, false, null),
      pair(9, false, null),
      pair(10, false, null),
    ] as EvalAggregate["replays"];
    expect(baselineComparison(aggregate({ replays }))).toEqual({ compared: 4, baselinePassed: 2, resultPassed: 2, points: 0 });
  });

  it("leaves out a case whose recorded session has no verdict", () => {
    const replays = [pair(1, false, true), pair(2, null, true)] as EvalAggregate["replays"];
    expect(baselineComparison(aggregate({ replays }))).toEqual({ compared: 1, baselinePassed: 0, resultPassed: 1, points: 100 });
  });

  it("has no change with no case to compare", () => {
    expect(baselineComparison(aggregate({ replays: [pair(1, true, null)] as EvalAggregate["replays"] })).points).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { EvalAggregate, Replay, SessionEvaluation } from "../api/client";
import { aggregatesCut, casesListed, completeAggregates, evaluatorKey, mergeByEvaluator, sessionsToLoad } from "./runAggregates";

const stats = (count: number, passRate: number | null = null) => ({ count, pass_rate: passRate });
const value = (passed: boolean) => ({ score: passed ? 1 : 0, value: passed ? "pass" : "fail", passed, min_score: null, max_score: null, target_score: null });
const aggregate = (over: Partial<EvalAggregate>): EvalAggregate =>
  ({ name: "scope_handling", evaluator_name: "scope-handling", evaluator_version_id: "v1", data_type: "categorical", baseline: stats(0), result: stats(0), replays: [], ...over }) as EvalAggregate;
// Replay p1 is the oldest. Its recorded session is s1 and its result session is r1.
const replay = (n: number): Replay => ({ id: `p${n}`, baseline_session_id: `s${n}`, result_session_id: `r${n}`, created: `2026-11-20T08:00:0${n}Z` }) as Replay;
const evaluation = (sessionId: string, passed: boolean, over: Partial<SessionEvaluation> = {}): SessionEvaluation =>
  ({ session_id: sessionId, name: "scope_handling", evaluator_version_id: "v1", passed, score: passed ? 1 : 0, value: passed ? "pass" : "fail", created: "2026-11-20T08:05:00Z", ...over }) as SessionEvaluation;

describe("aggregatesCut", () => {
  it("is false when each aggregate lists every replay with a value", () => {
    const agg = aggregate({ result: stats(2), replays: [{ replay_id: "p1", result: value(true) }, { replay_id: "p2", result: value(false) }] as EvalAggregate["replays"] });
    expect(aggregatesCut([agg])).toBe(false);
  });

  it("is true when an aggregate lists fewer replays than the run has results for", () => {
    const agg = aggregate({ result: stats(3), replays: [{ replay_id: "p2", result: value(true) }, { replay_id: "p3", result: value(true) }] as EvalAggregate["replays"] });
    expect(aggregatesCut([aggregate({ result: stats(2), replays: agg.replays }), agg])).toBe(true);
  });

  it("counts the scores of the recorded sessions too", () => {
    const agg = aggregate({ baseline: stats(3), result: stats(1), replays: [{ replay_id: "p3", baseline: value(true), result: value(true) }] as EvalAggregate["replays"] });
    expect(aggregatesCut([agg])).toBe(true);
  });

  // A run of 6 replays, cut to the 4 most recent: 3 verdicts and 3 "unscored" of one evaluator.
  it("sees the cut of an evaluator that Kitaru split by data type only after the merge", () => {
    const listed = ["p3", "p4", "p5", "p6"];
    const unscored = { score: null, value: "unscored", passed: null, min_score: null, max_score: null, target_score: null };
    const verdicts = aggregate({ result: stats(3), replays: listed.map((id, i) => ({ replay_id: id, baseline: null, result: i < 2 ? value(true) : null })) as EvalAggregate["replays"] });
    const str = aggregate({ data_type: "str", result: stats(3), replays: listed.map((id, i) => ({ replay_id: id, baseline: null, result: i < 2 ? null : unscored })) as EvalAggregate["replays"] });
    expect(aggregatesCut([verdicts, str])).toBe(false);
    expect(aggregatesCut(mergeByEvaluator([verdicts, str]))).toBe(true);
  });

  it("is true when the aggregates list fewer replays than the run has, also when the counts of values agree", () => {
    // 51 replays, one with no evaluation: 50 values, 50 replays listed.
    const listed = Array.from({ length: 50 }, (_, i) => ({ replay_id: `p${i + 2}`, baseline: null, result: value(true) }));
    const agg = aggregate({ result: stats(50), replays: listed as EvalAggregate["replays"] });
    expect(aggregatesCut([agg])).toBe(false);
    expect(aggregatesCut([agg], 51)).toBe(true);
    expect(aggregatesCut([agg], 50)).toBe(false);
  });

  it("does not use the total of a run with no aggregates", () => {
    expect(aggregatesCut([], 10)).toBe(false);
  });

  it("is false for a run with no result yet", () => {
    expect(aggregatesCut([aggregate({})])).toBe(false);
    expect(aggregatesCut([])).toBe(false);
  });
});

describe("casesListed", () => {
  const entry = (id: string) => ({ replay_id: id, baseline: null, result: null });

  it("counts each replay once, across the aggregates", () => {
    expect(casesListed([aggregate({ replays: [entry("p1"), entry("p2")] }), aggregate({ replays: [entry("p2"), entry("p3")] })])).toBe(3);
  });

  it("counts a replay with no result, and is 0 with no replays", () => {
    expect(casesListed([aggregate({ replays: [entry("p1")] })])).toBe(1);
    expect(casesListed([aggregate({})])).toBe(0);
    expect(casesListed([])).toBe(0);
  });
});

describe("sessionsToLoad", () => {
  const replays = [replay(1), replay(2), replay(3)];
  const listed = [{ replay_id: "p3", result: value(true) }] as EvalAggregate["replays"];

  it("gives the result session of each replay that an aggregate does not list", () => {
    expect(sessionsToLoad([aggregate({ result: stats(3), replays: listed })], replays)).toEqual(["r1", "r2"]);
  });

  it("adds the recorded sessions when the run has scores for them", () => {
    expect(sessionsToLoad([aggregate({ baseline: stats(3), result: stats(3), replays: listed })], replays)).toEqual(["r1", "s1", "r2", "s2"]);
  });

  it("gives nothing when each aggregate lists each replay", () => {
    const all = replays.map((r) => ({ replay_id: r.id, result: value(true) })) as EvalAggregate["replays"];
    expect(sessionsToLoad([aggregate({ result: stats(3), replays: all })], replays)).toEqual([]);
  });
});

describe("completeAggregates", () => {
  const replays = [replay(3), replay(1), replay(2)];
  const fromServer = { replay_id: "p3", baseline: null, result: value(true) };

  it("adds an entry for each replay that the server left out, oldest first", () => {
    const agg = aggregate({ result: stats(3), replays: [fromServer] as EvalAggregate["replays"] });
    const [done] = completeAggregates([agg], replays, [evaluation("r1", false), evaluation("r2", true)]);
    expect(done.replays).toEqual([
      { replay_id: "p1", baseline: null, result: value(false) },
      { replay_id: "p2", baseline: null, result: value(true) },
      fromServer,
    ]);
  });

  it("keeps the entry that the server gave", () => {
    const agg = aggregate({ result: stats(3), replays: [fromServer] as EvalAggregate["replays"] });
    const [done] = completeAggregates([agg], replays, [evaluation("r3", false)]);
    expect(done.replays.find((r) => r.replay_id === "p3")).toBe(fromServer);
  });

  it("uses only the evaluations of the aggregate's evaluator version and name", () => {
    const agg = aggregate({ result: stats(2), replays: [] });
    const others = [evaluation("r1", false, { evaluator_version_id: "v2" }), evaluation("r1", false, { name: "input_handling" }), evaluation("r1", true)];
    const [done] = completeAggregates([agg], [replay(1)], others);
    expect(done.replays).toEqual([{ replay_id: "p1", baseline: null, result: value(true) }]);
  });

  it("takes the newest evaluation of a session", () => {
    const agg = aggregate({ result: stats(2), replays: [] });
    const two = [evaluation("r1", true, { created: "2026-11-20T09:00:00Z" }), evaluation("r1", false, { created: "2026-11-20T08:00:00Z" })];
    expect(completeAggregates([agg], [replay(1)], two)[0].replays[0].result).toEqual(value(true));
  });

  it("gives the score of the recorded session only when the run has such scores", () => {
    const evaluations = [evaluation("r1", true), evaluation("s1", false)];
    const loopRun = completeAggregates([aggregate({ result: stats(2), replays: [] })], [replay(1)], evaluations);
    expect(loopRun[0].replays).toEqual([{ replay_id: "p1", baseline: null, result: value(true) }]);
    const withRecorded = completeAggregates([aggregate({ baseline: stats(2), result: stats(2), replays: [] })], [replay(1)], evaluations);
    expect(withRecorded[0].replays).toEqual([{ replay_id: "p1", baseline: value(false), result: value(true) }]);
  });

  it("gives a replay with no evaluation an entry with no values", () => {
    const [done] = completeAggregates([aggregate({ result: stats(2), replays: [] })], [replay(1)], []);
    expect(done.replays).toEqual([{ replay_id: "p1", baseline: null, result: null }]);
  });

  it("keeps an entry for a replay that the replay list does not have", () => {
    const stray = { replay_id: "p9", baseline: null, result: value(true) };
    const [done] = completeAggregates([aggregate({ result: stats(2), replays: [stray] as EvalAggregate["replays"] })], [replay(1)], [evaluation("r1", true)]);
    expect(done.replays.map((r) => r.replay_id)).toEqual(["p9", "p1"]);
  });
});

describe("mergeByEvaluator", () => {
  type Entry = EvalAggregate["replays"][number];
  const unscored = { score: null, value: "unscored", passed: null, min_score: null, max_score: null, target_score: null };
  const entry = (id: string, result: Entry["result"] = null, baseline: Entry["baseline"] = null): Entry => ({ replay_id: id, baseline, result });
  // The two groups that Kitaru gives an evaluator that returns a verdict for some sessions and "unscored" for others.
  const verdicts = (replays: Entry[], over: Partial<EvalAggregate> = {}) => aggregate({ data_type: "categorical", result: stats(2, 0.5), replays, ...over });
  const unscoredGroup = (replays: Entry[], over: Partial<EvalAggregate> = {}) => aggregate({ data_type: "str", result: stats(2), replays, ...over });

  it("merges the two groups of one evaluator into one, with one entry for each replay", () => {
    const merged = mergeByEvaluator([
      unscoredGroup([entry("p1"), entry("p2", unscored), entry("p3"), entry("p4", unscored)]),
      verdicts([entry("p1", value(true)), entry("p2"), entry("p3", value(false)), entry("p4")]),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].data_type).toBe("categorical");
    expect(merged[0].replays).toEqual([entry("p1", value(true)), entry("p2", unscored), entry("p3", value(false)), entry("p4", unscored)]);
  });

  it("keeps two evaluators that give the same result name apart", () => {
    const full = verdicts([entry("p1", value(true))], { name: "targeted_fix_scope", evaluator_name: "studybot-targeted-fix-scope", evaluator_version_id: "full-v2" });
    const mini = verdicts([entry("p1", value(false))], { name: "targeted_fix_scope", evaluator_name: "studybot-targeted-fix-scope-mini", evaluator_version_id: "mini-v1" });
    expect(mergeByEvaluator([full, mini])).toEqual([full, mini]);
  });

  it("keeps two result names of one evaluator version apart", () => {
    const scope = verdicts([entry("p1", value(true))], { name: "scope_handling" });
    const tone = verdicts([entry("p1", value(false))], { name: "tone" });
    expect(mergeByEvaluator([scope, tone])).toEqual([scope, tone]);
  });

  it("gives a replay that is empty in each group an empty entry", () => {
    const [merged] = mergeByEvaluator([verdicts([entry("p1", value(true)), entry("p2")]), unscoredGroup([entry("p1"), entry("p2")])]);
    expect(merged.replays[1]).toEqual(entry("p2"));
  });

  it("takes the entry with a verdict when two groups both have one for a replay", () => {
    expect(mergeByEvaluator([unscoredGroup([entry("p1", unscored)]), verdicts([entry("p1", value(false))])])[0].replays).toEqual([entry("p1", value(false))]);
    expect(mergeByEvaluator([verdicts([entry("p1", value(false))]), unscoredGroup([entry("p1", unscored)])])[0].replays).toEqual([entry("p1", value(false))]);
  });

  it("merges the values of the recorded sessions the same way", () => {
    const [merged] = mergeByEvaluator([verdicts([entry("p1", value(true), value(false)), entry("p2", unscored)]), unscoredGroup([entry("p1"), entry("p2", null, unscored)])]);
    expect(merged.replays).toEqual([entry("p1", value(true), value(false)), entry("p2", unscored, unscored)]);
  });

  it("groups by result name when the groups have no evaluator version", () => {
    const merged = mergeByEvaluator([
      verdicts([entry("p1", value(true)), entry("p2")], { evaluator_version_id: null }),
      unscoredGroup([entry("p1"), entry("p2", unscored)], { evaluator_version_id: null }),
      verdicts([entry("p1", value(true))], { name: "tone", evaluator_version_id: null }),
    ]);
    expect(merged.map((a) => [a.name, a.replays.length])).toEqual([["scope_handling", 2], ["tone", 1]]);
  });

  it("sums the counts and keeps the other stats of the group with verdicts", () => {
    const [merged] = mergeByEvaluator([unscoredGroup([entry("p1")], { baseline: stats(1) }), verdicts([entry("p1", value(true))], { baseline: stats(3, 1) })]);
    expect(merged.result).toEqual(stats(4, 0.5));
    expect(merged.baseline).toEqual(stats(4, 1));
  });

  it("returns an evaluator with one group as it is", () => {
    const only = verdicts([entry("p1", value(true)), entry("p2", value(false))]);
    expect(mergeByEvaluator([only])[0]).toBe(only);
  });

  // completeAggregates finds a session's evaluation by session, version and
  // name, with no data type, so it copies it into both groups of the evaluator.
  it("gives one entry for a replay that completeAggregates copied into both groups", () => {
    const listed = [entry("p2", value(false))];
    const groups = [verdicts(listed, { result: stats(2) }), unscoredGroup([entry("p2")], { result: stats(1) })];
    const completed = completeAggregates(groups, [replay(1), replay(2)], [evaluation("r1", true)]);
    const merged = mergeByEvaluator(completed);
    expect(merged).toHaveLength(1);
    expect(merged[0].replays).toEqual([entry("p1", value(true)), entry("p2", value(false))]);
  });
});

describe("evaluatorKey", () => {
  it("is the same for the groups that mergeByEvaluator merges, and differs for the cards it keeps apart", () => {
    expect(evaluatorKey(aggregate({ data_type: "categorical" }))).toBe(evaluatorKey(aggregate({ data_type: "str" })));
    const keys = [aggregate({}), aggregate({ evaluator_version_id: "v2" }), aggregate({ name: "tone" }), aggregate({ evaluator_version_id: null })].map(evaluatorKey);
    expect(new Set(keys).size).toBe(4);
  });
});

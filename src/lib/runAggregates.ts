// The results of one run, with the values of each replay.
//
// Kitaru's aggregates call lists the evaluation values of only the 50 most
// recent replays of a run. For a run with more replays, the values of the
// other replays come from the evaluations of their sessions. The functions
// here are pure. The calls are in runAggregatesQuery.ts.
import type { EvalAggregate, Replay, SessionEvaluation } from "../api/client";

type ReplayValues = EvalAggregate["replays"][number];
type Value = NonNullable<ReplayValues["result"]>;

// True when the aggregates leave out replays of the run: an aggregate lists
// fewer replays than it has values for, or, with `replayTotal` (the replays of
// a finished run), the aggregates list fewer replays than the run has. A
// replay with no evaluation is in no count of values, so only the total of the
// run shows that it is left out.
export function aggregatesCut(aggregates: EvalAggregate[], replayTotal?: number | null): boolean {
  if (aggregates.some((a) => (a.replays?.length ?? 0) < Math.max(a.result?.count ?? 0, a.baseline?.count ?? 0))) return true;
  return aggregates.length > 0 && replayTotal != null && casesListed(aggregates) < replayTotal;
}

// The number of replays that the aggregates list: the cases that a page has
// results for, with or without a pass/fail result.
export function casesListed(aggregates: EvalAggregate[]): number {
  return new Set(aggregates.flatMap((a) => (a.replays ?? []).map((r) => r.replay_id))).size;
}

// True when the run has scores for the recorded sessions. A Run that a Loop
// starts has none: the Evalve backend does not ask Kitaru to score them.
const scoresRecorded = (a: EvalAggregate) => (a.baseline?.count ?? 0) > 0;

// The replays that one or more aggregates do not list.
function unlisted(aggregates: EvalAggregate[], replays: Replay[]): Replay[] {
  const lists = aggregates.map((a) => new Set((a.replays ?? []).map((r) => r.replay_id)));
  return replays.filter((r) => lists.some((ids) => !ids.has(r.id)));
}

// The ids of the sessions whose evaluations completeAggregates needs: the
// result session of each replay that an aggregate does not list, and its
// recorded session when the run has scores for the recorded sessions.
export function sessionsToLoad(aggregates: EvalAggregate[], replays: Replay[]): string[] {
  const withRecorded = aggregates.some(scoresRecorded);
  const ids = new Set<string>();
  for (const r of unlisted(aggregates, replays)) {
    if (r.result_session_id) ids.add(r.result_session_id);
    if (withRecorded && r.baseline_session_id) ids.add(r.baseline_session_id);
  }
  return [...ids];
}

const valueOf = (e: SessionEvaluation | undefined): Value | null =>
  e ? { score: e.score ?? null, value: e.value ?? null, passed: e.passed ?? null, min_score: e.min_score ?? null, max_score: e.max_score ?? null, target_score: e.target_score ?? null } : null;

// Each aggregate with one entry for each replay of the run, oldest first, as
// the server orders its list. An entry that the server gave stays as it is.
// A replay that the server left out gets the values of the newest evaluation
// of the aggregate's evaluator version and name: for its result session, and
// for its recorded session when the run has scores for the recorded sessions.
// A replay with no evaluation gets an entry with no values, so that its case
// has no score and is not a pass.
export function completeAggregates(aggregates: EvalAggregate[], replays: Replay[], evaluations: SessionEvaluation[]): EvalAggregate[] {
  const key = (sessionId: string, of: { evaluator_version_id?: string | null; name: string }) => `${sessionId}|${of.evaluator_version_id ?? ""}|${of.name}`;
  const newest = new Map<string, SessionEvaluation>();
  for (const e of evaluations) {
    const k = key(e.session_id, e);
    const current = newest.get(k);
    if (!current || e.created > current.created) newest.set(k, e);
  }
  const find = (sessionId: string | null | undefined, agg: EvalAggregate) => (sessionId ? newest.get(key(sessionId, agg)) : undefined);
  const ordered = [...replays].sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""));
  const inRun = new Set(replays.map((r) => r.id));
  return aggregates.map((agg) => {
    const given = new Map((agg.replays ?? []).map((r) => [r.replay_id, r]));
    const list = ordered.map(
      (r): ReplayValues => given.get(r.id) ?? { replay_id: r.id, baseline: scoresRecorded(agg) ? valueOf(find(r.baseline_session_id, agg)) : null, result: valueOf(find(r.result_session_id, agg)) },
    );
    // An entry for a replay that the replay list does not have stays, in front.
    return { ...agg, replays: [...(agg.replays ?? []).filter((r) => !inRun.has(r.replay_id)), ...list] };
  });
}

// The key of one evaluator version and result name: the groups that
// mergeByEvaluator merges, and the result card of the run page.
export const evaluatorKey = (a: Pick<EvalAggregate, "evaluator_version_id" | "name">) => `${a.evaluator_version_id ?? ""}|${a.name}`;

const hasVerdict = (v: Value | null | undefined) => v?.passed != null;

// Of two entries for one replay: the one with a value, or the one with a
// verdict when both have a value.
const pick = (a: Value | null | undefined, b: Value | null | undefined): Value | null => (!a ? (b ?? null) : !b || hasVerdict(a) || !hasVerdict(b) ? a : b);

// True when a group has a pass or fail in its entries.
const holdsVerdicts = (a: EvalAggregate) => !!a.replays?.some((r) => hasVerdict(r.result) || hasVerdict(r.baseline));

// One aggregate for each evaluator version and result name (result name alone
// when there is no version), in the order the server gave them.
// Kitaru groups by data type too, so an evaluator that gives a verdict
// (categorical) for some sessions and "unscored" (str) for others has two
// groups. Each lists every replay, and a session has a value in one group at
// most. The merge keeps, for each replay, the entry with a value: an empty
// entry when no group has one, the entry with a verdict when two do. That
// also removes the copy that completeAggregates makes in both groups, since
// its key has no data type. The merged aggregate has the data type and stats
// of the group with verdicts, and the counts of all groups. An evaluator with
// one group stays as it is.
export function mergeByEvaluator(aggregates: EvalAggregate[]): EvalAggregate[] {
  const groups = new Map<string, EvalAggregate[]>();
  for (const a of aggregates) {
    const key = evaluatorKey(a);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const main = group.find(holdsVerdicts) ?? group[0];
    const byReplay = new Map<string, ReplayValues>();
    for (const a of group) {
      for (const r of a.replays ?? []) {
        const seen = byReplay.get(r.replay_id);
        byReplay.set(r.replay_id, seen ? { ...seen, result: pick(seen.result, r.result), baseline: pick(seen.baseline, r.baseline) } : r);
      }
    }
    const summed = (side: "result" | "baseline") => ({ ...main[side], count: group.reduce((n, a) => n + (a[side]?.count ?? 0), 0) });
    return { ...main, result: summed("result"), baseline: summed("baseline"), replays: [...byReplay.values()] };
  });
}

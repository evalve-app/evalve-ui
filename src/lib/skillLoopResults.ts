// The Final results section of a Skill Loop (MVP view): if the loop passed,
// its best lap, and the numbers of the lap in use. The numbers come from the
// replays of each lap in Kitaru. A backend Loop gets its end section from
// loopEnd.ts, with the numbers of the Evalve backend.
import { formatLongDuration, formatPercent } from "./format";
import { casePasses, passedCount, type EvaluatorReplays, type ReplayResult } from "./loopResults";
import { experimentName, type Criteria } from "./loops";
import type { LoopOutcome } from "./loopStatus";

const passCount = (passes: Map<string, boolean | null>) => [...passes.values()].filter((ok) => ok === true).length;

// The plain loop data that the Final results section reads. The result of the loop data hook fits it.
export type FinalResultsLoop = {
  outcome: LoopOutcome;
  laps: {
    lap: number;
    runs: { started_at?: string | null; ended_at?: string | null }[];
    evaluatorReplays: EvaluatorReplays[];
  }[];
  totalLaps: number;
  criteria: Pick<Criteria, "max_rounds"> | null;
};

export type FinalResults = {
  badge: { label: string; tone: "success" | "neutral" };
  line: string; // the outcome title, the best lap for a loop that did not pass, and the duration, then the outcome detail
  cards: { label: string; value: string; sub: string }[];
  note: { title: string; text: string };
};

type FinalLap = FinalResultsLoop["laps"][number];

// From the earliest run start to the latest run end, over the runs that are loaded. Null with no times.
function loopDuration(laps: FinalLap[]): string | null {
  const runs = laps.flatMap((l) => l.runs);
  const starts = runs.flatMap((r) => (r.started_at ? [r.started_at] : []));
  const ends = runs.flatMap((r) => (r.ended_at ? [r.ended_at] : []));
  if (!starts.length || !ends.length) return null;
  const time = (iso: string) => new Date(iso).getTime();
  const start = starts.reduce((a, b) => (time(b) < time(a) ? b : a));
  const end = ends.reduce((a, b) => (time(b) > time(a) ? b : a));
  return formatLongDuration(start, end);
}

// What the Final results section shows, or null for no section: a loop that
// runs, a canceled loop, and a loop with no laps have no final numbers.
// The numbers of a lap come from its first completed run, as in the Results table.
export function finalResults(loop: FinalResultsLoop): FinalResults | null {
  const outcome = loop.outcome;
  if (outcome.kind !== "completed" || loop.laps.length === 0) return null;

  // The pass rate of each lap that has a score: the cases that passed every gating evaluator.
  const scored = loop.laps.flatMap((lap) => {
    const passes = casePasses(lap.evaluatorReplays);
    return passes.size ? [{ lap, passes, rate: passCount(passes) / passes.size }] : [];
  });
  // The lap in use: the winning lap, or the best lap (the earliest lap with the highest pass rate).
  // The baseline lap tried no change, so it is not the best lap.
  const best = scored.filter((s) => s.lap.lap > 0).reduce<(typeof scored)[number] | null>((m, s) => (m == null || s.rate > m.rate ? s : m), null);
  const inUse = outcome.passed ? scored.find((s) => s.lap.lap === outcome.winnerLap) ?? null : best;
  const baselineLap = loop.laps.find((l) => l.lap === 0);
  const baseline = casePasses(baselineLap?.evaluatorReplays ?? []);
  // Got worse: passed in the baseline lap and failed in the lap in use. Null when one of the two has no score.
  const gotWorse = inUse && baseline.size ? [...inUse.passes].filter(([id, ok]) => ok === false && baseline.get(id) === true).length : null;

  const duration = loopDuration(loop.laps);
  const summary = [outcome.title, !outcome.passed && inUse ? `Best experiment: ${experimentName(inUse.lap.lap, "inline")}` : null, duration].filter(Boolean).join(" · ");

  const cards: FinalResults["cards"] = [];
  for (const e of inUse?.lap.evaluatorReplays ?? []) {
    if (e.replays.length === 0) continue; // a required evaluator that gave no result
    const count = (list: ReplayResult[]) => `${passedCount(list)} of ${list.length}`;
    const was = baselineLap?.evaluatorReplays.find((b) => b.evaluator === e.evaluator);
    cards.push({
      label: e.evaluator,
      value: formatPercent(passedCount(e.replays) / e.replays.length),
      sub: was && baselineLap !== inUse!.lap ? `${count(e.replays)} · was ${count(was.replays)}` : count(e.replays),
    });
  }
  // When the control experiment is in use, there is no second experiment to name.
  if (inUse && gotWorse != null) cards.push({ label: "Got worse", value: String(gotWorse), sub: inUse.lap.lap === 0 ? `of ${inUse.passes.size} cases` : `of ${inUse.passes.size} cases, control experiment to ${experimentName(inUse.lap.lap, "inline")}` });
  cards.push({ label: "Experiments", value: String(Math.max(loop.totalLaps - 1, 0)), sub: loop.criteria ? `after the control experiment · limit ${loop.criteria.max_rounds}` : "after the control experiment" });

  return {
    badge: outcome.passed ? { label: "Passed", tone: "success" } : { label: "Not passed", tone: "neutral" },
    line: `${summary}. ${outcome.detail}`,
    cards,
    note: { title: "Nothing was changed in your agent", text: `The loop only changed its own copy.${outcome.passed && inUse?.lap.lap !== 0 ? " The change of the winning experiment is below." : ""}` },
  };
}

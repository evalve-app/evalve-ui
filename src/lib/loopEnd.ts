// The Final results section of a backend Loop: how the Loop ended, with the
// numbers of the Evalve backend (ADR 0010 points 26 to 29). The backend picks
// the winner and the best Experiment, and lists the sessions that did worse.
// This file only puts those numbers into words: it has no rule of its own.
// A Skill Loop gets its Final results section from skillLoopResults.ts.
import type { LoopDetail } from "../api/evalve";
import { loopEndedAt, passedWithDraftPr } from "./backendLoops";
import { formatLongDuration } from "./format";
import { experimentName } from "./loops";
import { loopTarget, reliabilityPercent, reliabilityRoundingNote, reliabilityTarget, reliabilityTone } from "./loopTarget";
import { loopStatusLabel, type LoopOutcome } from "./loopStatus";

// What the Final results section shows. The Final results of a Skill Loop fit it.
export type FinalResultsView = {
  badge: { label: string; tone: "success" | "neutral" | "destructive" } | null;
  line: string;
  cards: { label: string; value: string; sub: string; tone?: ReturnType<typeof reliabilityTone> }[];
  // The sessions of the winner or the best Experiment that did worse than in the Control Experiment.
  // Each session keeps its id: two sessions can have the same name (see `caseName` in experiments.ts).
  worse?: { text: string; sessions: { id: string; name: string }[] } | null;
  // Why a score below the target still met it: the backend rounds both to two decimals for the check.
  rounding?: string[];
  note: { title: string; text?: string; prUrl?: string; prDetails?: { label: string; value: string }[] } | null;
};

export type LoopEndLoop = Pick<LoopDetail, "status" | "outcome" | "reason" | "winner" | "best_experiment" | "no_experiment_did_better" | "experiments" | "setup" | "created_at" | "updated_at" | "draft_pr">;

type Experiment = LoopEndLoop["experiments"][number];

// The reason that a Loop did not finish, when the backend gives none.
const NOT_FINISHED_REASON: Record<string, string> = {
  stopped_by_user: "The Loop owner canceled the Loop.",
  stopped_idle: "No change came before the wait limit.",
  error: "The Loop ended with an error.",
};

// The words for the limit that ended a Loop.
const LIMIT: Record<string, string> = {
  max_experiments: "The limit on Experiments ended the Loop",
  budget_reached: "The budget ended the Loop",
};

const PASSED = { label: "Completed", tone: "success" } as const;
const STOPPED = { label: "Stopped", tone: "neutral" } as const;
const NOTE_TITLE = "Nothing was changed in your agent";
const NOTE_TEXT = "The Loop only changed its own copy.";
const CONTROL = "Control Experiment";

// The rounding notes of the means that met the target, each with its card label.
function roundingNotes(target: string | undefined, means: [label: string, mean: string | null | undefined][]): string[] {
  return means.flatMap(([label, mean]) => {
    const note = reliabilityRoundingNote(mean, target);
    return note ? [means.length > 1 ? `${label}: ${note}` : note] : [];
  });
}

export const runCount = (count: number) => `${count} ${count === 1 ? "Run" : "Runs"}`;

// The complete Runs of an Experiment.
const completeRuns = (e: Experiment) => e.runs.filter((r) => r.result?.outcome === "complete").length;

function worseLine(e: Experiment | undefined, sessionName: (id: string) => string): FinalResultsView["worse"] {
  const ids = e?.worse_sessions;
  if (!ids) return null;
  if (!ids.length) return { text: "No session did worse than in the Control Experiment.", sessions: [] };
  return { text: `${ids.length} ${ids.length === 1 ? "session" : "sessions"} did worse than in the Control Experiment`, sessions: ids.map((id) => ({ id, name: sessionName(id) })) };
}

function experimentsCard(loop: LoopEndLoop): FinalResultsView["cards"][number] {
  return { label: "Experiments", value: String(Math.max(loop.experiments.length - 1, 0)), sub: `after the Control Experiment · limit ${loop.setup.max_experiments}` };
}

function passedNote(loop: LoopEndLoop): FinalResultsView["note"] {
  if (!passedWithDraftPr(loop)) {
    return { title: NOTE_TITLE, text: loop.winner ? `${NOTE_TEXT} Open the winning Experiment to see the change.` : NOTE_TEXT };
  }
  const record = loop.draft_pr;
  switch (record?.state) {
    case "opened":
      return {
        title: "Draft PR opened",
        prUrl: record.url?.startsWith("https://github.com/") ? record.url : undefined,
        prDetails: [
          ...(record.branch ? [{ label: "Branch", value: record.branch }] : []),
          ...(record.commit ? [{ label: "Commit", value: record.commit }] : []),
        ],
      };
    case "not_created":
      return { title: "No draft PR was created", text: record.reason ?? undefined };
    case "failed":
      return {
        title: "The draft PR hasn’t been created yet",
        text: [record.reason, "The Loop owner’s coding agent will try again the next time it checks the Loop’s status."].filter(Boolean).join(" "),
      };
    default:
      return { title: "Waiting for a draft PR result", text: "Waiting for the Loop owner’s coding agent to check status and report the draft PR result." };
  }
}

// The Final results of a backend Loop, or null while it runs.
// `sessionName` gives the name of a session of the cohort from its id.
export function loopEnd(loop: LoopEndLoop, sessionName: (id: string) => string = (id) => id): FinalResultsView | null {
  if (loop.status === "running") return null;

  if (loop.status !== "completed") {
    const reason = loop.reason ?? (loop.outcome ? NOT_FINISHED_REASON[loop.outcome] : null) ?? "";
    const outcome: LoopOutcome = { kind: loop.status === "failed" ? "failed" : "canceled", title: null };
    const { status } = loopStatusLabel(outcome);
    return { badge: { label: status, tone: loop.status === "failed" ? "destructive" : "neutral" }, line: `The Loop did not finish. ${reason}`.trim(), cards: [], worse: null, note: null };
  }

  const duration = formatLongDuration(loop.created_at, loopEndedAt(loop));
  const ran = duration === "—" ? "" : ` The Loop ran for ${duration}.`;
  const byNumber = (n: number) => loop.experiments.find((e) => e.number === n);
  const control = byNumber(0);
  const n = loop.setup.n;
  const firstRuns = "Winner score";
  const confirmation = "Confirmation score";
  const target = loopTarget(loop.setup);

  if (loop.outcome === "passed") {
    const note = passedNote(loop);
    const w = loop.winner;
    if (!w) return { badge: PASSED, line: `An Experiment passed.${ran}`, cards: [experimentsCard(loop)], note };
    return {
      badge: PASSED,
      line: `${experimentName(w.experiment)} is the winner.${ran}`,
      cards: [
        { label: firstRuns, value: reliabilityPercent(w.mean, target), sub: n == null ? "Initial Runs" : `First ${runCount(n)}`, tone: "success" },
        { label: confirmation, value: reliabilityPercent(w.confirmation_mean, target), sub: n == null ? "Fresh Runs" : `${runCount(n)} to confirm`, tone: "success" },
        experimentsCard(loop),
      ],
      worse: worseLine(byNumber(w.experiment), sessionName),
      rounding: roundingNotes(target, [[firstRuns, w.mean], [confirmation, w.confirmation_mean]]),
      note,
    };
  }

  if (loop.outcome === "already_passing") {
    const controlMean = loop.winner?.mean ?? control?.mean;
    return {
      badge: PASSED,
      line: `The Control Experiment already met the target.${ran}`,
      cards: [
        { label: CONTROL, value: reliabilityPercent(controlMean, target), sub: n == null ? "Reliability score" : runCount(n), tone: "success" },
        { label: "Target", value: reliabilityTarget(target), tone: "success", sub: loop.setup.target == null ? "based on Control" : "set when the Loop started" },
      ],
      rounding: roundingNotes(target, [[CONTROL, controlMean]]),
      note: { title: NOTE_TITLE, text: NOTE_TEXT },
    };
  }

  const limit = loop.outcome ? LIMIT[loop.outcome] : undefined;
  if (limit) {
    const best = loop.best_experiment;
    if (best) {
      const name = experimentName(best.experiment);
      return {
        badge: STOPPED,
        line: `${limit}. Best Experiment: ${name}.${ran}`,
        cards: [
          { label: name, value: reliabilityPercent(best.mean), sub: runCount(best.runs), tone: reliabilityTone(best.mean, best.control_mean, false) },
          { label: CONTROL, value: reliabilityPercent(best.control_mean), sub: runCount(best.control_runs) },
          experimentsCard(loop),
        ],
        worse: worseLine(byNumber(best.experiment), sessionName),
        note: { title: NOTE_TITLE, text: NOTE_TEXT },
      };
    }
    const why = loop.no_experiment_did_better ? `${limit}. No Experiment did better than the Control Experiment.` : `${limit} before any Experiment finished all of its Runs.`;
    return {
      badge: STOPPED,
      line: `${why}${ran}`,
      cards: [{ label: CONTROL, value: reliabilityPercent(control?.mean), sub: runCount(control ? completeRuns(control) : 0) }, experimentsCard(loop)],
      note: { title: NOTE_TITLE, text: NOTE_TEXT },
    };
  }

  // The backend gives one of the outcomes above for a completed Loop.
  return { badge: STOPPED, line: `${loop.reason ?? "The Loop ended."}${ran}`, cards: [], note: { title: NOTE_TITLE, text: NOTE_TEXT } };
}

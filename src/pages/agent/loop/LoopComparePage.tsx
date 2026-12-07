import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Alert } from "../../../design-system/components";
import { casesWarning, compareExperimentSettings, compareExperimentSummaries } from "../../../lib/loopExperiments";
import { loopTarget } from "../../../lib/loopTarget";
import { useLoopMode } from "../../../lib/loopMode";
import { experimentName } from "../../../lib/loops";
import { ExperimentPromptCard } from "./ExperimentDetailPanel";
import { SessionLegend, SessionSquares } from "./ExperimentsSection";
import { CompareCard, LapGrid, Legend } from "./LapViews";
import { useBackendLoopDetail } from "./useBackendLoop";
import type { LoopResults } from "./useLoopResults";
import { useSkillLoop } from "./useSkillLoop";

// The compare page of a Skill Loop, at skill-loop/:slug/compare.
export function SkillLoopComparePage() {
  const { agentId = "", slug = "" } = useParams();
  const loop = useSkillLoop(agentId, slug, { lapLimit: 200 });
  const mvp = useLoopMode() === "mvp";
  return <LoopCompare agentId={agentId} loop={loop} mvp={mvp} back={{ to: `/agents/${agentId}/skill-loop/${slug}`, label: slug }} />;
}

// The compare page of a backend Loop, at loop/:loopId/compare.
export function LoopComparePage() {
  const { agentId = "", loopId = "" } = useParams();
  const [params] = useSearchParams();
  const { loop, cases, casesFailed, isLoading, error, notFound } = useBackendLoopDetail(loopId);
  const numbers = (params.get("laps") ?? "")
    .split(",")
    .filter((value) => /^\d+$/.test(value))
    .map(Number)
    .filter(Number.isSafeInteger);
  const requested = [...new Set(numbers)];
  const experiments = (loop?.experiments ?? [])
    .filter((experiment) => requested.includes(experiment.number))
    .sort((a, b) => a.number - b.number);
  const missing = loop ? requested.filter((number) => !experiments.some((experiment) => experiment.number === number)) : [];
  const names = experiments.map((experiment) => experimentName(experiment.number));
  const summaries = compareExperimentSummaries(experiments, loop?.setup.n ?? null, cases, loop ? loopTarget(loop.setup) : undefined);
  const comparisons = loop && !missing.length ? compareExperimentSettings(loop, experiments.map((experiment) => experiment.number)) : [];
  const casesNote = casesWarning(casesFailed);

  return (
    <div className="tab-page">
      <div className="detail-header">
        <Link className="back-link" to={`/agents/${agentId}/loop/${loopId}`}>
          <ArrowLeft size={14} aria-hidden />
          {loop?.name ?? loopId}
        </Link>
        <h2 className="detail-title sans">Compare experiments{names.length ? `: ${names.join(", ")}` : ""}</h2>
      </div>

      {isLoading ? <p role="status">Loading Loop…</p> : null}
      {error || notFound ? (
        <Alert variant="destructive" title="Could not load this Loop">
          {notFound ? "This Loop could not be found." : error?.message}
        </Alert>
      ) : null}
      {missing.length ? (
        <Alert variant="destructive" title="Some selected Experiments are unavailable">
          Missing: {missing.map((number) => experimentName(number)).join(", ")}. Go back to the Loop to choose Experiments.
        </Alert>
      ) : null}
      {loop && !missing.length && experiments.length < 2 ? (
        <div className="empty-state">
          <p className="empty-title">Pick two Experiments</p>
          <p className="empty-text">Go back to the Loop, select two Experiments, and choose Compare experiments.</p>
        </div>
      ) : null}
      {summaries.rows.length >= 2 || (summaries.rows.length > 0 && missing.length > 0) ? (
        <section className="panel" aria-label="Selected Experiments">
          {casesNote ? <p className="field-hint field-hint-warning">{casesNote}</p> : null}
          <SessionLegend entries={summaries.legend} />
          <div className="results-wrap">
            <table className="results-table">
              <thead>
                <tr>
                  <th>Experiment</th>
                  <th>Reliability score</th>
                  <th>Sessions</th>
                  <th>Sessions that did worse than Control</th>
                </tr>
              </thead>
              <tbody>
                {summaries.rows.map((row) => (
                  <tr key={row.number}>
                    <th scope="row">{experimentName(row.number)}</th>
                    <td className="rs-rate">
                      {row.mean}
                      {row.confirmation != null ? <div className="rs-run-detail">Confirmation {row.confirmation}</div> : null}
                    </td>
                    <td><SessionSquares squares={row.sessions} /></td>
                    <td>
                      {row.worse?.note ? <span className="muted">{row.worse.note}</span> : null}
                      {row.worse?.sessions.length ? (
                        <ul className="rs-detail-list">
                          {row.worse.sessions.map((name, index) => <li key={index}>{name}</li>)}
                        </ul>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {comparisons.map(({ before, after, prompt }) => (
        <section key={`${before.number}-${after.number}`} className="panel" aria-label={`Changes from ${before.name} to ${after.name}`}>
          <div className="panel-head">
            <div className="panel-title">{before.name} → {after.name}</div>
          </div>
          <div className="config-body">
            <dl className="rs-detail-fields">
              <div>
                <dt>Model</dt>
                <dd className="mono">
                  {before.settings.model === after.settings.model && before.settings.model != null
                    ? `${before.settings.model} (unchanged)`
                    : `${before.settings.model ?? "Unknown"} → ${after.settings.model ?? "Unknown"}`}
                </dd>
              </div>
            </dl>
            <ExperimentPromptCard prompt={prompt} />
          </div>
        </section>
      ))}
    </div>
  );
}

// The laps picked on the loop page, side by side: their rows from the grid,
// then what changed between each lap and the next one picked.
function LoopCompare({ agentId, loop, mvp, back }: { agentId: string; loop: LoopResults; mvp: boolean; back: { to: string; label: string } }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = (params.get("laps") ?? "").split(",").map(Number).filter(Number.isFinite);
  const laps = loop.laps.filter((l) => wanted.includes(l.lap));
  const pairs = laps.slice(1).map((b, i) => [laps[i], b] as const);
  const single = mvp && laps.every((l) => l.runs.length <= 1);

  return (
    <div className="tab-page">
      <div className="detail-header">
        <button type="button" className="back-link" onClick={() => navigate(back.to)}>
          <ArrowLeft size={14} aria-hidden />
          {back.label}
        </button>
        <h2 className="detail-title sans">Compare experiments: {laps.map((l) => experimentName(l.lap, "short")).join(", ")}</h2>
      </div>

      {loop.error ? (
        <Alert variant="destructive" title="Could not load this loop">
          {loop.error.message}
        </Alert>
      ) : null}

      {!loop.isLoading && laps.length < 2 ? (
        <div className="empty-state">
          <p className="empty-title">Pick at least two experiments</p>
          <p className="empty-text">Go back to the loop, tick the experiments you want, and choose Compare.</p>
        </div>
      ) : null}

      {laps.length >= 2 ? (
        <>
          <div className="panel lap-panel">
            <div className="panel-head">
              <div>
                <div className="panel-title">Selected experiments</div>
                <div className="panel-sub">{single ? "Each cell is one case in that experiment's run." : "Each cell is one case across all of that experiment's runs."}</div>
              </div>
              <Legend single={single} />
            </div>
            <LapGrid laps={laps} cases={loop.cases} c={loop.criteria} winnerLap={loop.winnerLap} view={mvp ? "mvp" : "post"} />
          </div>
          {pairs.map(([a, b]) => (
            <CompareCard key={`${a.lap}-${b.lap}`} a={a} b={b} cases={loop.cases} agentId={agentId} view={mvp ? "mvp" : "post"} />
          ))}
        </>
      ) : null}
    </div>
  );
}

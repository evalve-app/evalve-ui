import { Link, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Alert } from "../../../design-system/components";
import { casesWarning, experimentsSection } from "../../../lib/loopExperiments";
import { completeRuns, controlExperiment } from "../../../lib/loopTarget";
import { ExperimentDetailPanel } from "./ExperimentDetailPanel";
import { ExperimentSessions } from "./ExperimentSessions";
import { useBackendLoopDetail } from "./useBackendLoop";

export function LoopExperimentPage() {
  const { agentId = "", loopId = "", experimentNumber = "" } = useParams();
  const { loop, cases, casesFailed, isLoading, notFound, error } = useBackendLoopDetail(loopId);
  const experiment = loop?.experiments.find((item) => String(item.number) === experimentNumber);
  const row = loop && experiment ? experimentsSection({ loop, cases }).rows.find((item) => item.number === experiment.number) : null;
  const casesNote = casesWarning(casesFailed);

  return (
    <div className="tab-page loop-review-page">
      <div className="detail-header">
        <Link className="back-link" to={`/agents/${agentId}/loop/${loopId}`}>
          <ArrowLeft size={14} aria-hidden />
          Back to Loop
        </Link>
        {row ? (
          <>
            <p className="detail-eyebrow">{loop?.name}</p>
            <h2 className="detail-title sans">{row.name}</h2>
            <p className="detail-description">{row.change}</p>
          </>
        ) : null}
      </div>
      {isLoading ? <p className="field-hint">Loading the Experiment…</p> : null}
      {error ? <Alert variant="destructive" title="Could not load the Loop">{error.message}</Alert> : null}
      {notFound || (loop && !row) ? <Alert variant="neutral" title="Experiment unavailable">The requested Experiment could not be found.</Alert> : null}
      {casesNote ? <p className="field-hint field-hint-warning">{casesNote}</p> : null}
      {loop && row && experiment ? (
        <>
          <section className="panel loop-experiment-details" aria-label="Experiment details">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">Reliability score</h3>
                <p className="field-hint"><strong className={row.meanTone ? `reliability-${row.meanTone}` : undefined}>{row.mean}</strong>
                  {row.confirmation ? <> · Confirmation <strong className={row.confirmation.tone ? `reliability-${row.confirmation.tone}` : undefined}>{row.confirmation.score}</strong></> : null}
                </p>
                {row.rounding ? <p className="field-hint">{row.rounding}</p> : null}
              </div>
            </div>
            <ExperimentDetailPanel detail={row.detail} />
          </section>
          <section className="panel" aria-labelledby="experiment-session-evidence">
            <h3 className="panel-title" id="experiment-session-evidence">Session evidence</h3>
            <ExperimentSessions loopId={loopId} experiment={experiment} cases={cases} controlRuns={completeRuns(controlExperiment(loop)).length} />
          </section>
        </>
      ) : null}
    </div>
  );
}

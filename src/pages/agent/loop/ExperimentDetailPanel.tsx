import { promptDiffOf, type DetailPrompt, type ExperimentDetail } from "../../../lib/loopExperiments";
import { PromptDiffLines } from "./PromptDiffLines";

// The read-only detail of an Experiment shows the
// field that it changed, its model and its prompt, each against its base, the
// sessions that did worse, the cost of each session, and the evaluators that
// the Control Experiment removed. The view model (`experimentDetail` in loopExperiments.ts) makes all
// the text. This component only lays it out.
export function ExperimentDetailPanel({ detail }: { detail: ExperimentDetail }) {
  return (
    <div className="rs-detail">
      <dl className="rs-detail-fields">
        {detail.base ? (
          <div>
            <dt>Base</dt>
            <dd>
              {detail.base.name}
              {detail.base.rationale ? <p className="field-hint">{detail.base.rationale}</p> : null}
            </dd>
          </div>
        ) : null}
        {detail.edit ? (
          // The field that the Experiment changed, with the proposed model as a tooltip for a model edit.
          <div>
            <dt>Changed</dt>
            <dd title={detail.edit.title ?? undefined}>{detail.edit.label}</dd>
          </div>
        ) : null}
        <div>
          <dt>Model</dt>
          <dd className="mono">{detail.model}</dd>
        </div>
      </dl>

      <ExperimentPromptCard prompt={detail.prompt} />

      {detail.worse ? (
        <div className="rs-detail-block">
          <div className="rs-detail-title">Sessions that did worse</div>
          {detail.worse.note ? (
            <p className="field-hint">{detail.worse.note}</p>
          ) : (
            <ul className="rs-detail-list">
              {detail.worse.sessions.map((name, i) => (
                <li key={i}>{name}</li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {detail.costs.length ? (
        <div className="rs-detail-block">
          <div className="rs-detail-title">Cost of each session</div>
          <dl className="rs-detail-fields">
            {detail.costs.map((c) => (
              <div key={c.sessionId}>
                <dt>{c.name}</dt>
                <dd>{c.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {detail.removed.length ? (
        <ul className="rs-detail-list">
          {detail.removed.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ExperimentPromptCard({ prompt }: { prompt: DetailPrompt }) {
  const diff = prompt.kind === "diff" ? promptDiffOf(prompt) : null;
  return (
    <div className="agent-diff-card">
      <div className="agent-diff-card-head">
        <span className="agent-diff-card-title">System prompt</span>
        {diff ? <span className="agent-diff-counts">{diff.countLine}</span> : null}
      </div>
      {prompt.kind === "unknown" ? <p className="agent-diff-message muted">{prompt.note}</p> : null}
      {prompt.kind === "full" ? (
        <div className="agent-diff-fallback">
          {prompt.note ? <p className="field-hint">{prompt.note}</p> : null}
          <pre className="code-block rs-detail-prompt">{prompt.text}</pre>
        </div>
      ) : null}
      {diff ? <PromptDiffLines lines={diff.lines} className="rs-detail-prompt" /> : null}
    </div>
  );
}

import type { ExperimentDetail } from "../../../lib/loopExperiments";

// What an Experiment of a backend Loop opens to show, next to "Show runs": its
// model and its prompt, each against its base, the sessions that did worse,
// the cost of each session, and the evaluators that the Control Experiment
// removed. The view model (`experimentDetail` in loopExperiments.ts) makes all
// the text. This component only lays it out.
export function ExperimentDetailPanel({ detail }: { detail: ExperimentDetail }) {
  const { prompt } = detail;
  return (
    <div className="rs-detail">
      <dl className="rs-detail-fields">
        <div>
          <dt>Model</dt>
          <dd className="mono">{detail.model}</dd>
        </div>
      </dl>

      <div className="agent-diff-card">
        <div className="agent-diff-card-head">
          <span className="agent-diff-card-title">System prompt</span>
          {prompt.kind === "diff" ? <span className="agent-diff-counts">{prompt.countLine}</span> : null}
        </div>
        {prompt.kind === "unknown" ? <p className="agent-diff-message muted">{prompt.note}</p> : null}
        {prompt.kind === "full" ? (
          <div className="agent-diff-fallback">
            {prompt.note ? <p className="field-hint">{prompt.note}</p> : null}
            <pre className="code-block rs-detail-prompt">{prompt.text}</pre>
          </div>
        ) : null}
        {prompt.kind === "diff" ? (
          <div className="agent-diff-lines rs-detail-prompt" role="group" aria-label="System prompt diff">
            {prompt.lines.map((l, i) => (
              <div key={i} className={`agent-diff-line ${l.kind}`}>
                <span className="agent-diff-num" aria-hidden>
                  {l.oldNumber ?? ""}
                </span>
                <span className="agent-diff-num" aria-hidden>
                  {l.newNumber ?? ""}
                </span>
                <span className="agent-diff-sign" aria-label={l.kind === "add" ? "added" : l.kind === "del" ? "removed" : undefined}>
                  {l.sign}
                </span>
                <span className="agent-diff-text">{l.text}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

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

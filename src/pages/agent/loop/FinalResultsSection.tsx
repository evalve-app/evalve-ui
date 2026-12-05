import { Alert, Badge } from "../../../design-system/components";
import type { FinalResultsView } from "../../../lib/loopEnd";

// The Final results section of the loop page (MVP view): how the loop ended.
// A view model makes all the text and the numbers, and this component lays
// them out: `finalResults` (skillLoopResults.ts) for a Skill Loop, and
// `loopEnd` (loopEnd.ts) for a backend Loop.
export function FinalResultsSection({ view }: { view: FinalResultsView | null }) {
  if (!view) return null;
  return (
    <section className="final-results" aria-labelledby="final-results-title">
      <div className="final-results-head">
        <div className="final-results-title-row">
          <h3 id="final-results-title" className="final-results-title">
            Final results
          </h3>
          {view.badge ? (
            <Badge variant={view.badge.tone} dot>
              {view.badge.label}
            </Badge>
          ) : null}
        </div>
        <p className="final-results-line">{view.line}</p>
      </div>

      {view.cards.length ? (
        <div className="final-results-cards">
          {view.cards.map((card) => (
            <div key={card.label} className="final-results-card">
              <span className="final-results-card-label">{card.label}</span>
              <span className={card.tone ? `final-results-card-value reliability-${card.tone}` : "final-results-card-value"}>{card.value}</span>
              <span className="final-results-card-sub">{card.sub}</span>
            </div>
          ))}
        </div>
      ) : null}

      {view.rounding?.map((text) => (
        <p key={text} className="final-results-line">{text}</p>
      ))}

      {view.worse ? (
        view.worse.sessions.length ? (
          <details className="final-results-worse">
            <summary>{view.worse.text}</summary>
            <ul>
              {view.worse.sessions.map((session) => (
                <li key={session.id}>{session.name}</li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="final-results-worse">{view.worse.text}</p>
        )
      ) : null}

      {view.note ? (
        <Alert variant="neutral" title={view.note.title}>
          {view.note.text}
          {view.note.prUrl ? (
            <a className="inline-link" href={view.note.prUrl} target="_blank" rel="noopener noreferrer">View draft PR on GitHub</a>
          ) : null}
          {view.note.prDetails?.length ? (
            <dl className="final-results-pr-details">
              {view.note.prDetails.map(({ label, value }) => (
                <div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>
              ))}
            </dl>
          ) : null}
        </Alert>
      ) : null}
    </section>
  );
}

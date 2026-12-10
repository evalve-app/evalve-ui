import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button } from "../../../design-system/components";
import type { components } from "../../../api/evalve-schema";
import type { ReplayEvidence } from "../../../lib/loopEvidence";
import { evaluatorVerdict } from "../../../lib/loopTarget";
import { experimentName } from "../../../lib/loops";
import { loopFailedReplaysQuery } from "../../../lib/queries";

export function ProposalEvidence({ loopId, run }: { loopId: string; run: components["schemas"]["ProposalRunEvidence"] }) {
  const [open, setOpen] = useState(false);
  const query = useInfiniteQuery({
    ...loopFailedReplaysQuery(loopId, run.experiment_number, run.run_number, run.run_id),
    enabled: open,
  });
  const pages = query.data?.pages ?? [];
  const rows = pages.flatMap((page) => page.evidence);
  const remaining = pages.at(-1)?.remaining ?? 0;
  const failed = run.evidence_page.total;

  return (
    <section className="panel proposal-evidence" aria-labelledby="proposal-evidence-heading">
      <h3 className="panel-title" id="proposal-evidence-heading">Evidence for the next Experiment</h3>
      <p className="field-hint">{experimentName(run.experiment_number)} · Run {run.run_number}</p>
      {failed > 0 ? (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>{failed} failed {failed === 1 ? "Replay" : "Replays"}</summary>
          {open ? (
            <div className="proposal-evidence-pages">
              {query.isPending ? <p className="field-hint" role="status">Loading failed Replays…</p> : null}
              {query.isError ? (
                <>
                  <p className="field-hint field-hint-warning" role="alert">Could not load failed Replays.</p>
                  <Button variant="ghost" size="sm" onClick={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}>Retry</Button>
                </>
              ) : null}
              {rows.map((row) => <FailedReplay key={row.replay_id} row={row} />)}
              {query.isSuccess && !rows.length ? <p className="field-hint">No failed Replays are available.</p> : null}
              {query.hasNextPage && !query.isError ? (
                <Button variant="outline" size="sm" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                  {query.isFetchingNextPage ? "Loading…" : `Load more (${remaining} remaining)`}
                </Button>
              ) : null}
            </div>
          ) : null}
        </details>
      ) : <p className="field-hint">No failed Replays in this Run.</p>}
    </section>
  );
}

function FailedReplay({ row }: { row: ReplayEvidence }) {
  return (
    <details>
      <summary>{row.case}</summary>
      {row.result_session_id ? <Link className="inline-link" to={`/sessions/${row.result_session_id}`}>Open Replay session</Link> : null}
      {row.input != null ? <><p className="field-label">Input</p><pre className="code-block">{evidenceText(row.input)}</pre></> : null}
      {row.reply != null ? <><p className="field-label">Reply</p><pre className="code-block">{evidenceText(row.reply)}</pre></> : null}
      {Object.keys(row.evaluations).length ? (
        <ul className="rs-detail-list">{Object.entries(row.evaluations).map(([name, evaluation]) => (
          <li key={name}>
            <strong>{name}</strong> · {evaluatorVerdict(evaluation)}
            {evaluation.explanation ? <p className="field-hint">{evaluation.explanation}</p> : null}
          </li>
        ))}</ul>
      ) : null}
    </details>
  );
}

function evidenceText(value: components["schemas"]["JsonValue"]): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

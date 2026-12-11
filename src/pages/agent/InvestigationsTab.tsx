import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { SearchCheck } from "lucide-react";
import { listInvestigations } from "../../api/client";
import { Alert, StatusLabel } from "../../design-system/components";
import { useEmptyPreview } from "../../lib/emptyPreview";
import { formatDateTime, formatRelative } from "../../lib/format";
import { newInvestigationPrompt } from "../../lib/handoffPrompts";
import { investigationRows } from "../../lib/investigations";
import { HandoffPromptButton } from "./HandoffPromptButton";

// Investigations for one agent, most recently updated first.
export function InvestigationsTab() {
  const { agentId = "" } = useParams();
  const investigations = useQuery({ queryKey: ["investigations", agentId], queryFn: () => listInvestigations(agentId) });
  const preview = useEmptyPreview().on;

  const rows = investigationRows(preview ? [] : (investigations.data ?? []));

  return (
    <div className="tab-page">
      <div className="toolbar">
        <div className="toolbar-left">
          <p className="toolbar-intro">Review a set of sessions to understand where your agent went right or wrong.</p>
        </div>
        <div className="toolbar-right">
          <HandoffPromptButton label="New investigation" handoff={newInvestigationPrompt} />
        </div>
      </div>

      {investigations.isError ? (
        <Alert variant="destructive" title="Could not load investigations">
          {investigations.error.message}
        </Alert>
      ) : null}

      {investigations.isSuccess && rows.length === 0 ? (
        <div className="empty-state">
          <SearchCheck size={24} aria-hidden />
          <p className="empty-title">No investigations yet</p>
          <p className="empty-text">An investigation is a named set of sessions that a person reviews one at a time. Select New investigation to get a prompt for your coding agent.</p>
        </div>
      ) : null}

      {investigations.isPending || rows.length > 0 ? (
        <div className="table-card">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th className="fill">Description</th>
                <th>Status</th>
                <th>Reviewed</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {investigations.isPending
                ? Array.from({ length: 4 }, (_, i) => (
                    <tr key={i} className="row-skeleton">
                      <td colSpan={5}>
                        <span className="skeleton-bar" />
                      </td>
                    </tr>
                  ))
                : rows.map((r) => (
                    <tr key={r.id}>
                      <td className="mono"><Link className="inline-link" to={r.id}>{r.name}</Link></td>
                      <td className="shrink">
                        <span className="cohort-desc muted" title={r.description ?? undefined}>
                          {r.description || "—"}
                        </span>
                      </td>
                      <td>
                        <StatusLabel status={r.status} tone={r.statusTone}>
                          {r.statusLabel}
                        </StatusLabel>
                      </td>
                      <td className="mono">{r.reviewed}</td>
                      <td className="muted" title={formatDateTime(r.updated)}>
                        {formatRelative(r.updated)}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

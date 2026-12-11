import { useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Copy, StickyNote } from "lucide-react";
import { getInvestigation, getSession, listInvestigationSessions, listReviewAnnotations, listSessionNodes, type Agent, type InvestigationReviewSession } from "../../api/client";
import { Alert, Badge, Button } from "../../design-system/components";
import { formatDateTime, formatDuration, formatRelative } from "../../lib/format";
import { resumeInvestigationPrompt } from "../../lib/handoffPrompts";
import { buildSteps, pretty, stepSummary, stepTitle } from "../../lib/sessionNodes";

import { Payload, StepRow, TimeBar } from "../SessionPage";

const verdicts = ["acceptable", "problematic", "uncertain"] as const;
type Draft = { answers?: Record<string, string>; verdict?: string; note?: string };

export function InvestigationReviewPage() {
  const { agentId = "", investigationId = "", stage } = useParams();
  return <Review key={investigationId} agentId={agentId} investigationId={investigationId} stage={stage} />;
}

function Review({ agentId, investigationId, stage }: { agentId: string; investigationId: string; stage?: string }) {
  const navigate = useNavigate();
  const agent = useOutletContext<Agent | undefined>();
  const investigation = useQuery({ queryKey: ["investigation", investigationId], queryFn: () => getInvestigation(investigationId) });
  const worklist = useQuery({
    queryKey: ["investigation-worklist", investigationId],
    queryFn: () => listInvestigationSessions(investigationId),
    enabled: investigation.data?.agent_id === agentId,
  });
  const [position, setPosition] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const sessions = worklist.data ?? [];
  const item = sessions[position];
  const back = `/agents/${agentId}/investigations`;
  const base = `${back}/${investigationId}`;
  const error = investigation.error ?? worklist.error;

  if (error) return <Alert variant="destructive" title="Could not load investigation">{error.message}</Alert>;
  if (investigation.data === null) {
    return <Alert variant="destructive" title="Investigation not found">This agent has no investigation with this id. <Link to={back}>Back to investigations</Link></Alert>;
  }
  if (!investigation.data) return <p className="muted" role="status">Loading investigation…</p>;
  if (investigation.data.agent_id !== agentId) {
    return <Alert variant="destructive" title="Investigation belongs to a different agent"><Link to={back}>Back to investigations</Link></Alert>;
  }
  if (worklist.isPending) return <p className="muted" role="status">Loading sessions…</p>;
  // An unknown stage, or /review with no session to show, goes to the landing page.
  if (stage && stage !== "summary" && !(stage === "review" && item)) return <Navigate to={base} replace />;
  const metadata = investigation.data;
  const questionCount = sessions.reduce((count, row) => count + row.questions.length, 0);
  const hasProgress = metadata.status !== "pending" || Object.keys(drafts).length > 0;
  return (
    <div className="tab-page investigation-review">
      <nav className="breadcrumb" aria-label="Investigation breadcrumb">
        <Link to={back}>Investigations</Link>
        <ChevronRight size={14} aria-hidden />
        {stage ? <><Link to={base}>{metadata.name}</Link><ChevronRight size={14} aria-hidden /><span>{stage === "summary" ? "Summary" : "Review"}</span></> : <span aria-current="page">{metadata.name}</span>}
      </nav>
      {stage === "summary" ? (
        <ReviewSummary agentId={agentId} investigationId={investigationId} name={metadata.name} sessions={sessions} drafts={drafts} back={back} />
      ) : stage === "review" && item ? (
        <div className="review-workspace">
          <ReviewSession key={item.id} item={item} draft={drafts[item.id] ?? {}}
            position={position} total={sessions.length} onDone={() => navigate(`${base}/summary`)}
            onEdit={(update) => setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], ...update } }))}
            previous={<Button variant="outline" icon={ChevronLeft} disabled={position === 0} onClick={() => setPosition(position - 1)}>Prev</Button>}
            next={<>
              <Button variant="ghost" onClick={() => position + 1 < sessions.length ? setPosition(position + 1) : navigate(`${base}/summary`)}>Skip</Button>
              <Button icon={ChevronRight} onClick={() => position + 1 < sessions.length ? setPosition(position + 1) : navigate(`${base}/summary`)}>{position + 1 < sessions.length ? "Next" : "Finish review"}</Button>
            </>} />
        </div>
      ) : (
        <section className="review-landing">
          <h2>{metadata.name}</h2>
          <div className="review-meta">
            <Badge variant="outline">{sessions.length} {sessions.length === 1 ? "session" : "sessions"}</Badge>
            {agent && <Badge variant="outline">{agent.name}</Badge>}
            <Badge variant="outline"><time dateTime={metadata.created} title={formatDateTime(metadata.created)}>Created {formatRelative(metadata.created)}</time></Badge>
          </div>
          {metadata.description && <p>{metadata.description}</p>}
          <div>
            <h3 className="section-title">What you’ll be asked</h3>
            <p>{questionCount} {questionCount === 1 ? "question" : "questions"} across {sessions.length} {sessions.length === 1 ? "session" : "sessions"}.</p>
          </div>
          {sessions.length > 0 && <Button onClick={() => navigate(`${base}/review`)}>{hasProgress ? "Resume reviewing" : "Start reviewing"}</Button>}
          {metadata.status === "completed" && <Link className="inline-link" to={`${base}/summary`}>View summary</Link>}
        </section>
      )}
    </div>
  );
}

function ReviewSummary({ agentId, investigationId, name, sessions, drafts, back }: {
  agentId: string; investigationId: string; name: string; sessions: InvestigationReviewSession[]; drafts: Record<string, Draft>; back: string;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const saved = useQuery({
    queryKey: ["investigation-summary-annotations", investigationId, sessions.map((row) => row.session_id)],
    queryFn: () => Promise.all(sessions.map((row) => listReviewAnnotations(row.session_id))),
  });
  const reviewed = sessions.filter((row) => row.verdict).length;
  const notes = saved.data?.flat().filter((note) => !note.investigation_session_id).length;
  const counts = verdicts.map((verdict) => sessions.filter((row) => row.verdict === verdict).length);
  const prompt = resumeInvestigationPrompt(agentId, { id: investigationId, name }, window.location.origin);
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Could not copy");
    }
  }
  return (
    <section className="review-landing review-summary">
      <h2>{reviewed} of {sessions.length} sessions reviewed{notes === undefined ? "" : ` · ${notes} notes written`}</h2>
      {saved.isError && <Alert variant="destructive" title="Could not load saved notes">{saved.error.message}</Alert>}
      <div className="review-meta">{verdicts.map((v, i) => <Badge variant="outline" key={v}>{v[0].toUpperCase() + v.slice(1)} {counts[i]}</Badge>)}</div>
      {Object.keys(drafts).length > 0 && <p className="muted">Your local drafts are excluded from this saved summary.</p>}
      <div className="review-summary-prompt">
        <h3 className="section-title">Back to the terminal</h3>
        <p className="muted">Copy this prompt into your coding agent to continue from the saved review.</p>
        <pre className="review-payload">{prompt}</pre>
        <div className="review-meta">
          <Button icon={Copy} onClick={copyPrompt}>Copy prompt</Button>
          <Link className="inline-link" to={back}>Done</Link>
          <span aria-live="polite">{copyStatus}</span>
        </div>
      </div>
    </section>
  );
}

function ReviewSession({ item, draft, onEdit, position, total, onDone, previous, next }: {
  item: InvestigationReviewSession; draft: Draft; onEdit: (update: Draft) => void;
  position: number; total: number; onDone: () => void; previous: ReactNode; next: ReactNode;
}) {
  const id = item.session_id;
  const session = useQuery({ queryKey: ["session", id], queryFn: () => getSession(id) });
  const nodes = useQuery({ queryKey: ["review-nodes", id], queryFn: () => listSessionNodes(id) });
  const notes = useQuery({ queryKey: ["review-annotations", id], queryFn: () => listReviewAnnotations(id) });
  const annotations = notes.data ?? [];
  const evidenceError = session.error ?? nodes.error;
  const steps = buildSteps(nodes.data ?? []);
  const [mode, setMode] = useState<"thread" | "timeline">("thread");
  const [panel, setPanel] = useState<"details" | "notes">("details");
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const selectedStep = steps.find(({ node }) => node.id === selectedId);
  const selected = selectedStep?.node;
  const detail = session.data;
  const callCount = steps.filter(({ node }) => node.node_type === "llm_call").length;
  const toolCount = steps.filter(({ node }) => node.node_type === "tool_call").length;
  function selectStep(index: number) {
    setSelectedId(steps.find((step) => step.index === index)?.node.id ?? "");
    setPanel("details");
  }
  const visible = steps.filter((step) => `${stepTitle(step.node)} ${stepSummary(step)}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <div className="toolbar review-navigation">
        <div className="toolbar-left">
          <strong aria-live="polite">Session {position + 1} of {total}</strong>
          {detail && <Link className="inline-link mono" to={`/sessions/${id}`} target="_blank" rel="noreferrer">#{detail.number}</Link>}
        </div>
        <div className="toolbar-right">
          <span className="muted">Preview only. Changes stay on this page.</span>
          <Button variant="outline" onClick={onDone}>I’m done</Button>
        </div>
      </div>
      <progress className="review-progress" value={position + 1} max={total} aria-label="Position in investigation" />
      <div className="review-trace-layout">
        <section className="review-evidence" aria-label="Session evidence">
          <div className="toolbar review-trace-toolbar">
            <div className="toolbar-left">
              <Button variant={mode === "thread" ? "default" : "outline"} aria-pressed={mode === "thread"} onClick={() => setMode("thread")}>Thread</Button>
              <Button variant={mode === "timeline" ? "default" : "outline"} aria-pressed={mode === "timeline"} onClick={() => setMode("timeline")}>Timeline</Button>
              <input className="ev-input" aria-label="Filter trace steps" placeholder="Filter nodes…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            {nodes.isSuccess && <span className="review-trace-stats mono">{callCount} model {callCount === 1 ? "call" : "calls"} · {toolCount} tool {toolCount === 1 ? "call" : "calls"}{detail?.started_at && detail.ended_at ? ` · ${formatDuration(detail.started_at, detail.ended_at)}` : ""}</span>}
          </div>
          {evidenceError && <Alert variant="destructive" title="Could not load trace">{evidenceError.message}</Alert>}
          {nodes.isPending && <p className="muted">Loading trace…</p>}
          {nodes.isSuccess && visible.length === 0 && <p className="muted">{steps.length ? "No matching trace steps." : "No trace steps recorded."}</p>}
          {detail && visible.length > 0 && (
            <div className="review-timebar">
              <TimeBar steps={visible} start={detail.started_at} end={detail.ended_at} selected={selectedStep?.index ?? null} onSelect={selectStep} />
            </div>
          )}
          {visible.length > 0 && (
            <ol className="node-list review-node-list">
              {(mode === "thread" ? visible : [...visible].sort((a, b) => (a.node.started_at ?? "").localeCompare(b.node.started_at ?? "") || a.index - b.index)).map((step) => (
                <li key={step.node.id} style={{ marginInlineStart: mode === "thread" ? `${Math.min(step.depth, 5) * 1.5}rem` : undefined }}>
                  <StepRow step={step} active={selectedId === step.node.id} onSelect={() => selectStep(step.index)} />
                </li>
              ))}
            </ol>
          )}
        </section>
        <aside className="review-inspector" aria-label="Trace inspector">
          <h3 className="section-title">{selected ? stepTitle(selected) : "This session"}</h3>
          <div className="review-inspector-tabs">
            <Button variant="ghost" aria-pressed={panel === "details"} onClick={() => setPanel("details")}>Details</Button>
            <Button variant="ghost" aria-pressed={panel === "notes"} onClick={() => setPanel("notes")}>Notes</Button>
          </div>
          {panel === "details" ? (
            <>
              {selected && <Button variant="outline" onClick={() => setSelectedId("")}>Whole session</Button>}
              <Evidence label="Asked" value={selected ? selected.inputs : session.data?.inputs} />
              <Evidence label="Returned" value={selected ? selected.outputs : session.data?.outputs} />
            </>
          ) : (
            <>
              {annotations.filter((a) => !a.investigation_session_id).map((a) => <p className="review-note" key={a.id}>{pretty(a.value)}</p>)}
              <label className="review-field">
                <span><StickyNote size={16} aria-hidden /> Annotate session</span>
                <textarea className="ev-input textarea" rows={3} aria-label="Session note" placeholder="Add a separate trace note"
                  value={draft.note ?? ""} onChange={(e) => onEdit({ note: e.target.value })} />
              </label>
            </>
          )}
        </aside>
      </div>
      <section className="review-form" aria-label="Review questions">
        {notes.isError && <Alert variant="destructive" title="Could not load saved answers and notes">{notes.error.message}</Alert>}
        {item.questions.map((question) => {
          const saved = annotations.find((a) => a.investigation_session_id === item.id && a.question_key === question.key);
          return (
            <label className="review-field" key={question.key}>
              <span>{question.question}</span>
              <textarea className="ev-input textarea" rows={3} placeholder="Your answer"
                value={draft.answers?.[question.key] ?? (saved ? pretty(saved.value) : "")}
                onChange={(e) => onEdit({ answers: { ...draft.answers, [question.key]: e.target.value } })} />
            </label>
          );
        })}
      </section>
      <nav className="toolbar review-navigation review-footer" aria-label="Investigation sessions">
        {previous}
        <fieldset className="review-verdict">
          <legend className="section-title">Session verdict</legend>
          <div className="review-options">
            {verdicts.map((verdict) => (
              <label key={verdict} className="review-verdict-option">
                <input type="radio" name="session-verdict" value={verdict}
                  checked={(draft.verdict ?? item.verdict) === verdict}
                  onChange={() => onEdit({ verdict })} />
                <span>{verdict[0].toUpperCase() + verdict.slice(1)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="toolbar-right">{next}</div>
      </nav>
    </>
  );
}

function Evidence({ label, value }: { label: string; value: unknown }) {
  if (value == null) return null;
  return <details className="review-payload-section" open><summary>{label}</summary><Payload value={value} /></details>;
}

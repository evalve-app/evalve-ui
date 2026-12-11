import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Copy, MessageSquarePlus } from "lucide-react";
import { createAnswer, createNote, deleteAnnotation, getCurrentAccount, setInvestigationStatus, setSessionVerdict, type InvestigationVerdict, updateAnnotation, getInvestigation, getSession, listInvestigationSessions, listReviewAnnotations, listSessionNodes, type Agent, type Annotation, type InvestigationReviewSession } from "../../api/client";
import { Alert, Badge, Button } from "../../design-system/components";
import { formatDateTime, formatDuration, formatRelative } from "../../lib/format";
import { resumeInvestigationPrompt } from "../../lib/handoffPrompts";
import { answerChange, nextInvestigationStatus, type AnswerChange } from "../../lib/investigations";
import { buildSteps, pretty, stepSummary, stepTitle } from "../../lib/sessionNodes";

import { Payload, StepRow, TimeBar } from "../SessionPage";

const verdicts = ["acceptable", "problematic", "uncertain"] as const;
type Note = { id: string; value: string; created: string; nodeId: string | null; mine: boolean };
type Draft = { verdict?: InvestigationVerdict; note?: string };
type NoteFilter = "all" | "session" | "nodes";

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
  const queryClient = useQueryClient();
  // Saves a verdict, then moves the investigation to in progress or completed.
  const saveVerdict = useMutation({
    mutationFn: async ({ row, verdict }: { row: InvestigationReviewSession; verdict: InvestigationVerdict }) => {
      await setSessionVerdict(investigationId, row.session_id, verdict);
      const current = investigation.data?.status;
      // Count from the server, not this page: another reviewer may have saved a
      // verdict since it loaded. Unsaved drafts do not count.
      const latest = await listInvestigationSessions(investigationId);
      const reviewed = latest.filter((s) => s.verdict).length;
      const status = current ? nextInvestigationStatus(current, latest.length, reviewed) : null;
      if (status) await setInvestigationStatus(investigationId, status);
    },
    // A failed save shows the saved verdict again, not the one that was not saved.
    onError: (_error, { row }) => setDrafts((prev) => ({ ...prev, [row.id]: { ...prev[row.id], verdict: undefined } })),
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["investigation-worklist", investigationId] }),
      queryClient.invalidateQueries({ queryKey: ["investigation", investigationId] }),
    ]),
  });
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
        <ReviewSummary agentId={agentId} investigationId={investigationId} name={metadata.name} sessions={sessions} back={back} />
      ) : stage === "review" && item ? (
        <div className="review-workspace">
          <ReviewSession key={item.id} item={item} draft={drafts[item.id] ?? {}}
            position={position} total={sessions.length} onDone={() => navigate(`${base}/summary`)}
            onEdit={(update) => setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], ...update } }))}
            onVerdict={(verdict) => {
              setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], verdict } }));
              saveVerdict.mutate({ row: item, verdict });
            }}
            verdictStatus={saveVerdict.isPending ? "Saving…" : saveVerdict.isError ? `Not saved: ${saveVerdict.error.message}` : ""}
            verdictSaving={saveVerdict.isPending}
            previous={<Button variant="outline" icon={ChevronLeft} disabled={position === 0} onClick={() => setPosition(position - 1)}>Prev</Button>}
            next={<>
              <Button variant="ghost" onClick={() => position + 1 < sessions.length ? setPosition(position + 1) : navigate(`${base}/summary`)}>Skip</Button>
              <Button icon={ChevronRight} disabled={!(drafts[item.id]?.verdict ?? item.verdict) || saveVerdict.isPending}
                title={(drafts[item.id]?.verdict ?? item.verdict) ? undefined : "Pick a verdict to continue"}
                onClick={() => position + 1 < sessions.length ? setPosition(position + 1) : navigate(`${base}/summary`)}>{position + 1 < sessions.length ? "Next" : "Finish review"}</Button>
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

function ReviewSummary({ agentId, investigationId, name, sessions, back }: {
  agentId: string; investigationId: string; name: string; sessions: InvestigationReviewSession[]; back: string;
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

function ReviewSession({ item, draft, onEdit, onVerdict, verdictStatus, verdictSaving, position, total, onDone, previous, next }: {
  item: InvestigationReviewSession; draft: Draft; onEdit: (update: Draft) => void;
  onVerdict: (verdict: InvestigationVerdict) => void; verdictStatus: string; verdictSaving: boolean;
  position: number; total: number; onDone: () => void; previous: ReactNode; next: ReactNode;
}) {
  const id = item.session_id;
  const session = useQuery({ queryKey: ["session", id], queryFn: () => getSession(id) });
  const nodes = useQuery({ queryKey: ["review-nodes", id], queryFn: () => listSessionNodes(id) });
  const notes = useQuery({ queryKey: ["review-annotations", id], queryFn: () => listReviewAnnotations(id) });
  const me = useQuery({ queryKey: ["me"], queryFn: getCurrentAccount });
  const annotations = notes.data ?? [];
  const evidenceError = session.error ?? nodes.error;
  const steps = buildSteps(nodes.data ?? []);
  const [mode, setMode] = useState<"thread" | "timeline">("thread");
  const [panel, setPanel] = useState<"details" | "notes">("details");
  const [filter, setFilter] = useState("");
  const [noteFilter, setNoteFilter] = useState<NoteFilter>("all");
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
  // Saved notes: the annotations that answer no question, newest first.
  const sessionNotes: Note[] = annotations.filter((a) => !a.investigation_session_id).map((a) => ({
    id: a.id, value: pretty(a.value), created: a.created, nodeId: a.selector?.node_id ?? null, mine: a.owner_id === me.data?.id,
  })).sort((a, b) => b.created.localeCompare(a.created));
  const shownNotes = sessionNotes.filter((note) => noteFilter === "all" || (noteFilter === "nodes") === (note.nodeId !== null));
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: ({ value, nodeId }: { value: string; nodeId: string | null }) => createNote(id, value, nodeId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["review-annotations", id] }),
  });
  const [annotating, setAnnotating] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: async ({ noteId, text }: { noteId: string; text: string | null }) => {
      if (text === null) await deleteAnnotation(noteId);
      else await updateAnnotation(noteId, text);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["review-annotations", id] });
      setEditing(null);
      setDeleting(null);
    },
  });
  const [stepNote, setStepNote] = useState("");
  // The note boxes are locked while a save runs, so clearing them on success
  // never drops text typed after Save note.
  function saveNote() {
    const value = draft.note?.trim();
    if (!value) return;
    save.mutate({ value, nodeId: selectedId || null }, { onSuccess: () => onEdit({ note: "" }) });
  }
  function saveStepNote(nodeId: string) {
    const value = stepNote.trim();
    if (!value) return;
    save.mutate({ value, nodeId }, { onSuccess: () => { setStepNote(""); setAnnotating(null); } });
  }
  function noteTarget(nodeId: string | null) {
    if (!nodeId) return null;
    const step = steps.find(({ node }) => node.id === nodeId);
    return step ? `node ${step.index}, ${step.node.name}` : "node";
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
          <span className="muted">Answers, notes and verdicts are saved.</span>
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
                <li key={step.node.id} className="review-step" style={{ marginInlineStart: mode === "thread" ? `${Math.min(step.depth, 5) * 1.5}rem` : undefined }}>
                  <StepRow step={step} active={selectedId === step.node.id || annotating === step.node.id} onSelect={() => selectStep(step.index)} />
                  <button type="button" className="review-annotate" aria-expanded={annotating === step.node.id}
                    onClick={() => { setAnnotating(annotating === step.node.id ? null : step.node.id); setStepNote(""); save.reset(); }}>
                    <MessageSquarePlus size={12} aria-hidden /> Annotate
                  </button>
                  {annotating === step.node.id && (
                    <div className="review-annotate-card">
                      <span className="mono review-note-target">{noteTarget(step.node.id)}</span>
                      <textarea className="ev-input textarea" rows={3} autoFocus placeholder="What should the team know about this?"
                        aria-label={`Note on ${noteTarget(step.node.id)}`} disabled={save.isPending} value={stepNote} onChange={(e) => setStepNote(e.target.value)} />
                      {save.isError && <p className="review-note-error" role="alert">{save.error.message}</p>}
                      <div className="review-annotate-actions">
                        <Button disabled={!stepNote.trim() || save.isPending} onClick={() => saveStepNote(step.node.id)}>{save.isPending ? "Saving…" : "Save note"}</Button>
                        <Button variant="ghost" onClick={() => setAnnotating(null)}>Cancel</Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
        <aside className="review-inspector" aria-label="Trace inspector">
          <div className="review-inspector-head">
            <h3 className="section-title">{selected ? stepTitle(selected) : "This session"}</h3>
            <div className="review-inspector-tabs" role="tablist">
              <Button variant="ghost" role="tab" aria-selected={panel === "details"} aria-pressed={panel === "details"} onClick={() => setPanel("details")}>Details</Button>
              <Button variant="ghost" role="tab" aria-selected={panel === "notes"} aria-pressed={panel === "notes"} onClick={() => setPanel("notes")}>
                Notes <Badge variant="outline">{sessionNotes.length}</Badge>
              </Button>
            </div>
          </div>
          <div className="review-inspector-body">
            {panel === "details" ? (
              <>
                {selected && <Button variant="outline" onClick={() => setSelectedId("")}>Whole session</Button>}
                <Evidence label="Asked" value={selected ? selected.inputs : session.data?.inputs} />
                <Evidence label="Returned" value={selected ? selected.outputs : session.data?.outputs} />
              </>
            ) : (
              <>
                <textarea className="ev-input textarea" rows={3} placeholder="What went wrong, or what went right?"
                  aria-label={selected ? `Note on ${stepTitle(selected)}` : "Note on this session"} disabled={save.isPending}
                  value={draft.note ?? ""} onChange={(e) => onEdit({ note: e.target.value })} />
                {save.isError && !annotating && <p className="review-note-error" role="alert">{save.error.message}</p>}
                <div><Button disabled={!draft.note?.trim() || save.isPending} onClick={saveNote}>{save.isPending && !annotating ? "Saving…" : "Save note"}</Button></div>
                <hr className="review-divider" />
                <div className="review-note-filter" role="group" aria-label="Show notes">
                  {(["all", "session", "nodes"] as const).map((value) => (
                    <Button key={value} variant={noteFilter === value ? "secondary" : "outline"} aria-pressed={noteFilter === value} onClick={() => setNoteFilter(value)}>
                      {value === "all" ? "All" : value === "session" ? "Session" : "Nodes"}
                    </Button>
                  ))}
                </div>
                {notes.isError && <Alert variant="destructive" title="Could not load notes">{notes.error.message}</Alert>}
                {notes.isSuccess && shownNotes.length === 0 && <p className="muted">No notes yet.</p>}
                <ul className="review-note-list">
                  {shownNotes.map((note) => (
                    <li key={note.id}>
                      {note.nodeId && <span className="mono review-note-target">{noteTarget(note.nodeId)}</span>}
                      <span className="muted review-note-meta">{note.mine ? "You" : "Teammate"}, <time dateTime={note.created}>{formatDateTime(note.created)}</time></span>
                      {editing?.id === note.id ? (
                        <>
                          <textarea className="ev-input textarea" rows={3} autoFocus aria-label="Edit note" disabled={change.isPending}
                            value={editing.text} onChange={(e) => setEditing({ id: note.id, text: e.target.value })} />
                          <div className="review-annotate-actions">
                            <Button disabled={!editing.text.trim() || editing.text.trim() === note.value || change.isPending}
                              onClick={() => change.mutate({ noteId: note.id, text: editing.text.trim() })}>{change.isPending ? "Saving…" : "Save"}</Button>
                            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                          </div>
                        </>
                      ) : (
                        <p className="review-note">{note.value}</p>
                      )}
                      {note.mine && editing?.id !== note.id && (deleting === note.id ? (
                        <div className="review-annotate-actions">
                          <span className="muted review-note-meta">Delete this note?</span>
                          <Button variant="destructive" size="sm" disabled={change.isPending} onClick={() => change.mutate({ noteId: note.id, text: null })}>{change.isPending ? "Deleting…" : "Delete"}</Button>
                          <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <div className="review-note-actions">
                          <Button variant="link" size="sm" onClick={() => { change.reset(); setDeleting(null); setEditing({ id: note.id, text: note.value }); }}>Edit</Button>
                          <Button variant="link" size="sm" onClick={() => { change.reset(); setEditing(null); setDeleting(note.id); }}>Delete</Button>
                        </div>
                      ))}
                      {change.isError && (editing?.id === note.id || deleting === note.id) && <p className="review-note-error" role="alert">{change.error.message}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </aside>
      </div>
      <section className="review-form" aria-label="Review questions">
        {notes.isError && <Alert variant="destructive" title="Could not load saved answers and notes">{notes.error.message}</Alert>}
        {item.questions.map((question) => {
          const saved = annotations.find((a) => a.investigation_session_id === item.id && a.question_key === question.key);
          // Wait for the saved answers, so the field starts from them.
          if (!notes.isSuccess) return null;
          return <AnswerField key={question.key} item={item} question={question} saved={saved} />;
        })}
      </section>
      <nav className="toolbar review-navigation review-footer" aria-label="Investigation sessions">
        {previous}
        <fieldset className="review-verdict" disabled={verdictSaving}>
          <legend className="section-title">Session verdict</legend>
          <div className="review-options">
            {verdicts.map((verdict) => (
              <label key={verdict} className="review-verdict-option">
                <input type="radio" name="session-verdict" value={verdict}
                  checked={(draft.verdict ?? item.verdict) === verdict}
                  onChange={() => onVerdict(verdict)} />
                <span>{verdict[0].toUpperCase() + verdict.slice(1)}</span>
              </label>
            ))}
          </div>
          <span className={verdictStatus.startsWith("Not saved") ? "review-note-error" : "muted review-note-meta"} role="status">
            {verdictStatus || (draft.verdict ?? item.verdict ? "" : "Pick a verdict to continue")}
          </span>
        </fieldset>
        <div className="toolbar-right">{next}</div>
      </nav>
    </>
  );
}

// Saves an answer the way Kitaru's review page does: when the field loses focus
// (Ctrl or Cmd+Enter and Esc also leave it), and when the session changes.
// An edit replaces the saved answer; an emptied field deletes it.
function AnswerField({ item, question, saved }: { item: InvestigationReviewSession; question: InvestigationReviewSession["questions"][number]; saved?: Annotation }) {
  const queryClient = useQueryClient();
  const savedText = saved ? pretty(saved.value) : "";
  // The reviewer's own text, null until they type. An untouched field shows the
  // latest saved answer, so a newer answer from another tab is never written over.
  const [edit, setEdit] = useState<string | null>(null);
  const value = edit ?? savedText;
  const save = useMutation({
    mutationFn: async ({ change, text }: { change: AnswerChange; text: string }) => {
      if (change === "create") return createAnswer(item.id, question.key, text, question.highlights?.[0]?.selector ?? null);
      if (change === "update" && saved) return updateAnnotation(saved.id, text);
      if (change === "delete" && saved) return deleteAnnotation(saved.id);
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["review-annotations", item.session_id] }),
      queryClient.invalidateQueries({ queryKey: ["investigation-summary-annotations", item.investigation_id] }),
    ]),
  });
  // The text being saved now. Blur and leaving the session both commit, so a
  // second commit of the same text waits for the first instead of saving twice.
  const saving = useRef<string | null>(null);
  function commit() {
    if (edit === null || saving.current === edit) return;
    const change = answerChange(saved ? savedText : null, edit);
    if (change === "none") return setEdit(null);
    saving.current = edit;
    save.mutate({ change, text: edit.trim() }, {
      // Runs after the saved answers reload, so the field then shows the saved text.
      onSuccess: () => setEdit(null),
      onSettled: () => { saving.current = null; },
    });
  }
  const commitRef = useRef(commit);
  useEffect(() => { commitRef.current = commit; });
  useEffect(() => () => commitRef.current(), []);
  function leaveOnKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.key === "Enter" && (e.metaKey || e.ctrlKey)) || e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }
  return (
    <label className="review-field">
      <span>{question.question}</span>
      <textarea className="ev-input textarea" rows={3} placeholder="Your answer" disabled={save.isPending}
        value={value} onChange={(e) => setEdit(e.target.value)} onBlur={commit} onKeyDown={leaveOnKey} />
      <span className={save.isError ? "review-note-error" : "muted review-note-meta"} role="status">
        {save.isPending ? "Saving…" : save.isError ? `Not saved: ${save.error.message}` : save.isSuccess ? "Saved" : ""}
      </span>
    </label>
  );
}

function Evidence({ label, value }: { label: string; value: unknown }) {
  if (value == null) return null;
  return <details className="review-payload-section" open><summary>{label}</summary><Payload value={value} /></details>;
}

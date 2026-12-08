import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { getCurrentAccount, listAgentVersions, listExperiments } from "../../../api/client";
import { getBackendVersion, getModelCatalog } from "../../../api/evalve";
import { allLoopsQuery, evaluatorsQuery } from "../../../lib/queries";
import { Button } from "../../../design-system/components";
import { versionLabel } from "../../../lib/cohorts";
import { createCopyFeedback, type CopyState } from "../../../lib/copyFeedback";
import { approvedRules, buildEvalveLoopPrompt, evalveMcpInstallCommands } from "../../../lib/evalveLoopHandoff";
import { formatDateTime } from "../../../lib/format";
import { approveButtons, nextApproveState, type ApproveAction, type ApproveState } from "../../../lib/loopApprove";
import { modelCatalogState, sameModelIds, type ModelCatalogState, type ReadyModelCatalog } from "../../../lib/modelCatalog";
import { cohortVersionText, newLoopRules, updateLoopChangeOptions, type LoopChangeOptions, type Rigor, type SetupValues } from "../../../lib/loopSetup";
import { budgetLimitText, liveBackendVersion, nameInUse, startedLoop } from "../../../lib/newLoop";
import { useCohorts } from "../../../lib/useCohorts";
import { CHANGE_FIELD_LABELS, slugify } from "../../../lib/loops";
import { NewLoopSetupCard } from "./SetupCard";

const CHANGES: LoopChangeOptions["changes"] = ["system_prompt", "model"];
// How often the page requests the Loops of the viewer while it waits for the coding agent to start the Loop.
const POLL_MS = 4000;
// How long the copy button says "Prompt copied" after a copy.
const COPIED_MS = 2000;

// The New Loop page. A person fills in the setup, approves it and gets the handoff
// prompt. The coding agent starts the Loop with the Evalve MCP: this page makes
// no call that starts a Loop.
export function NewLoopPage() {
  const { agentId = "" } = useParams();
  return <NewLoopForm key={agentId} agentId={agentId} />;
}

function NewLoopForm({ agentId }: { agentId: string }) {
  const navigate = useNavigate();
  const versions = useQuery({ queryKey: ["versions", agentId], queryFn: () => listAgentVersions(agentId), refetchOnMount: "always" });
  const orderedVersions = useMemo(() => [...(versions.data ?? [])].sort((a, b) => b.version - a.version), [versions.data]);
  const latestId = versions.isFetchedAfterMount && versions.isSuccess ? orderedVersions[0]?.id : undefined;
  const [selectedId, setSelectedId] = useState("");
  useEffect(() => {
    if (latestId) setSelectedId((current) => current || latestId);
  }, [latestId]);
  const selectedVersion = orderedVersions.find((v) => v.id === selectedId);
  const versionProblem = versions.isError ? "Could not load agent versions."
    : !versions.isFetchedAfterMount || versions.isPending ? "Loading agent versions…"
    : selectedId && !selectedVersion ? "The selected agent version is no longer available. Choose another version."
    : !latestId ? "This agent has no available versions." : null;
  const { cohorts, versionsByCohort } = useCohorts(agentId);
  const evaluators = useQuery(evaluatorsQuery());
  // Only to select in advance the evaluators of the newest experiment of the agent. The page works without it.
  const experiments = useQuery({ queryKey: ["experiments", agentId], queryFn: () => listExperiments(agentId) });
  // The state of the Approve flow. It is browser state only: a reload returns the page to "edit".
  const [approval, setApproval] = useState<ApproveState>("edit");
  // The version line of the handoff prompt and the install commands need the backend version. Without it, Approve is
  // not available. Approve reads it again: the page can be open during a backend upgrade.
  const health = useQuery({ queryKey: ["evalve-backend-version"], queryFn: getBackendVersion });
  // The name check: the running Loops of this agent, from each account.
  const runningLoops = useQuery(allLoopsQuery(agentId, { status: "running" }));
  const me = useQuery({ queryKey: ["me"], queryFn: getCurrentAccount });
  const myId = me.data?.id;
  // After the copy, the page waits for the coding agent to start the Loop. There is no time limit.
  const myLoops = useQuery({
    ...allLoopsQuery(agentId, { ownerAccountId: myId }),
    enabled: !!myId,
    refetchInterval: approval === "copied" ? POLL_MS : false,
  });

  const liveCohortOptions = (cohorts.data ?? []).flatMap((c) =>
    (versionsByCohort[c.id] ?? []).map((v) => ({ id: v.id, caseCount: v.session_count, text: cohortVersionText({ name: c.name, version: versionLabel(v), caseCount: v.session_count }) })),
  );
  const liveEvaluators = (evaluators.data ?? []).filter((e) => !e.agent_id || e.agent_id === agentId);
  // What the page had at the time of Approve. The locked card and the handoff prompt use it until Cancel, so that
  // a later answer cannot put a value in the handoff prompt that the person did not approve.
  // - `evaluators`: the evaluators with their versions.
  // - `cohort`: the selected version and the case count used for the automatic Runs.
  // - `modelCatalog`: the approved IDs and their check time, when model changes are enabled.
  // - `version`: the backend version.
  // - `prompt`: the exact handoff prompt that was approved.
  // - `seenIds`: the Loops of the viewer, from a read at the time of Approve. Null when that read fails (see `startedLoop`).
  // - `reading`: that read has no answer yet. The copy waits for it, so that the wait after the copy always
  //   starts with the Loops of before the copy.
  const [approved, setApproved] = useState<{
    evaluators: typeof liveEvaluators;
    cohort: (typeof liveCohortOptions)[number];
    agentVersion: { id: string; version: number };
    modelCatalog: ReadyModelCatalog | null;
    version: string;
    prompt: string;
    seenIds: ReadonlySet<string> | null;
    reading: boolean;
  } | null>(null);
  const agentEvaluators = approved?.evaluators ?? liveEvaluators;
  const cohortOptions = approved ? [approved.cohort] : liveCohortOptions;
  // Before Approve, only the answer of the newest health call counts: the query keeps the version of an older
  // answer when a later call fails.
  const liveVersion = liveBackendVersion(health.data, health.error);
  const backendVersion = approved?.version ?? liveVersion;
  // The number of the current approval. Cancel starts a new number, and a clipboard write or a read of the Loops
  // of an older number changes nothing.
  const approvalNumber = useRef(0);
  const recent = useMemo(() => [...(experiments.data ?? [])].sort((a, b) => b.created.localeCompare(a.created))[0], [experiments.data]);

  const [name, setName] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [cohortVersionId, setCohortVersionId] = useState("");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [{ changes, draftPr }, setChangeOptions] = useState<LoopChangeOptions>({
    changes: ["system_prompt"],
    draftPr: false,
  });
  const modelChanges = changes.includes("model");
  const catalogVersionId = selectedVersion?.id ?? "";
  const catalog = useQuery({
    queryKey: ["model-catalog", catalogVersionId],
    queryFn: ({ signal }) => getModelCatalog(catalogVersionId, signal),
    enabled: modelChanges && !!catalogVersionId && !versionProblem,
    refetchOnWindowFocus: true,
  });
  const [catalogChanged, setCatalogChanged] = useState(false);
  const liveCatalog = modelChanges && catalogVersionId && !versionProblem ? modelCatalogState(catalogVersionId, catalog) : null;
  const [rigor, setRigor] = useState<Rigor>("medium");
  const [n, setN] = useState("");
  const [k, setK] = useState("");
  const [improvement, setImprovement] = useState("");
  const [target, setTarget] = useState("");
  const [maxExperiments, setMaxExperiments] = useState("6");
  const [budget, setBudget] = useState(5);
  const [showBuiltIn, setShowBuiltIn] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  // True for a short time after each copy of the handoff prompt. After that, the button offers a second copy.
  const [justCopied, setJustCopied] = useState(false);
  const justCopiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(justCopiedTimer.current), []);

  const firstCohortVersionId = liveCohortOptions[0]?.id;
  useEffect(() => {
    if (!cohortVersionId && firstCohortVersionId) setCohortVersionId(firstCohortVersionId);
  }, [firstCohortVersionId, cohortVersionId]);
  useEffect(() => {
    // When the experiments do not load, no evaluator is selected in advance.
    if (picked === null && evaluators.data && (experiments.data || experiments.isError)) setPicked(recent ? recent.evaluators.map((e) => e.evaluator) : []);
  }, [experiments.data, experiments.isError, evaluators.data, picked, recent]);

  const chosen = picked ?? [];
  const isBuiltIn = (n: string) => n.startsWith("kitaru/");
  // A built-in evaluator shows only when it is selected, or when the person shows the built-in evaluators.
  const visibleEvaluators = agentEvaluators.filter((e) => showBuiltIn || !isBuiltIn(e.name) || chosen.includes(e.name));
  const builtInCount = agentEvaluators.filter((e) => isBuiltIn(e.name) && !chosen.includes(e.name)).length;
  const slug = slugify(name);
  // The name check runs only in the edit state: after Approve, the coding agent starts a Loop with this name.
  const taken = approval === "edit" && nameInUse(runningLoops.data ?? [], agentId, slug);
  const cohort = cohortOptions.find((o) => o.id === cohortVersionId);
  const selectedEvaluators = agentEvaluators.filter((e) => chosen.includes(e.name)).map((e) => ({ ref: `${e.name}@${e.latest_version}` }));

  // The values of the editable setup card, and the function that takes its changes.
  const setup: SetupValues = { name, hypothesis, cohortVersionId, evaluators: chosen, changes, rigor, n, k, improvement, target, maxExperiments, budget, draftPr };
  const rules = newLoopRules(setup, cohort?.caseCount ?? null);
  const setupLocked = approval !== "edit";
  function changeSetup(change: Partial<SetupValues>) {
    if (change.name !== undefined) setName(change.name);
    if (change.hypothesis !== undefined) setHypothesis(change.hypothesis);
    if (change.cohortVersionId !== undefined) setCohortVersionId(change.cohortVersionId);
    if (change.evaluators !== undefined) setPicked(change.evaluators);
    if (change.changes !== undefined) setCatalogChanged(false);
    if (change.changes !== undefined || change.draftPr !== undefined) {
      setChangeOptions((current) => updateLoopChangeOptions(current, change, setupLocked));
    }
    if (change.rigor !== undefined) setRigor(change.rigor);
    if (change.n !== undefined) setN(change.n);
    if (change.k !== undefined) setK(change.k);
    if (change.improvement !== undefined) setImprovement(change.improvement);
    if (change.target !== undefined) setTarget(change.target);
    if (change.maxExperiments !== undefined) setMaxExperiments(change.maxExperiments);
    if (change.budget !== undefined) setBudget(change.budget);
  }

  const agentVersion = approved?.agentVersion ?? selectedVersion;
  const displayedCatalog = approved ? approved.modelCatalog : liveCatalog;
  const problems = [
    !approved && versionProblem,
    !slug && "Give the loop a name.",
    taken && `A Loop named ${slug} is running on this agent.`,
    !cohort && "Pick a cohort.",
    selectedEvaluators.length === 0 && "Pick at least one evaluator.",
    changes.length === 0 && "Pick at least one thing that may change.",
    ...Object.values(rules.errors),
    !backendVersion && (health.isPending ? "Reading the Evalve backend…" : "Could not reach the Evalve backend."),
  ].filter(Boolean) as string[];
  const hasProblem = problems.length > 0 || (!approved && modelChanges && liveCatalog?.kind !== "ready");

  // The handoff prompt of the setup that the form has, for a backend version. `null` while the setup has a problem.
  function promptFor(version: string, modelIds: readonly string[]): string | null {
    if (!agentVersion || rules.rigorN === null || rules.rigorK === null || rules.maxExperiments === null || hasProblem) return null;
    return buildEvalveLoopPrompt(
      { backendVersion: version, rigorRuns: { n: rules.rigorN, k: rules.rigorK } },
      {
        name: name.trim(),
        agent_version: `${agentId}@${agentVersion.version}`,
        ...(hypothesis.trim() ? { hypothesis: hypothesis.trim() } : {}),
        cohort_version_id: cohortVersionId,
        evaluators: selectedEvaluators,
        allowed_changes: changes,
        allowed_models: modelIds,
        ...approvedRules(rules),
        max_experiments: rules.maxExperiments,
        budget_usd: String(budget),
        ...(draftPr ? { draft_pr: true as const } : {}),
      },
    );
  }
  const prompt = approved?.prompt ?? "";

  // The Approve flow. An inactive button does nothing.
  const buttons = approveButtons(approval, { hasProblem });
  const act = (action: ApproveAction) => setApproval((state) => nextApproveState(state, action, { hasProblem }));
  async function approve() {
    if (!buttons.approve || !liveVersion || !cohort || !selectedVersion) return;
    const reviewed = liveCatalog?.kind === "ready" ? liveCatalog : null;
    const draftPrompt = promptFor(liveVersion, reviewed?.ids ?? []);
    if (!draftPrompt) return;
    const mine = approvalNumber.current;
    setCatalogChanged(false);
    // The Loops of the viewer are not known yet: the list that the page has can be old (see `startedLoop`).
    setApproved({ evaluators: liveEvaluators, cohort, agentVersion: selectedVersion, modelCatalog: reviewed, version: liveVersion, prompt: draftPrompt, seenIds: null, reading: true });
    act("approve");
    // Reads the Loops of the viewer at the time of Approve. A Loop that started and ended while the person
    // filled the setup is then a Loop that the page saw, not the new Loop.
    // Reads the backend version too: the version of the page load is old after a backend upgrade.
    const [available, fresh, backend, catalogRead] = await Promise.all([
      versions.refetch(), myId ? myLoops.refetch() : null, health.refetch(), reviewed ? catalog.refetch() : null,
    ]);
    // Not after Cancel: that approval is gone.
    if (mine !== approvalNumber.current) return;
    // "Get prompt" waits for these reads, so the person did not see the handoff prompt of the old version.
    const version = liveBackendVersion(backend.data, backend.error);
    const current = catalogRead?.fetchStatus === "idle" ? modelCatalogState(selectedVersion.id, catalogRead) : null;
    const verified = current?.kind === "ready" ? current : null;
    const idsChanged = !!(reviewed && verified && !sameModelIds(reviewed, verified));
    const promptNow = version ? promptFor(version, verified?.ids ?? []) : null;
    if (!version || !promptNow || available.error || !available.data?.some((v) => v.id === selectedVersion.id) || (reviewed && !verified) || idsChanged) {
      setCatalogChanged(idsChanged);
      setApproved(null);
      setApproval("edit");
      return;
    }
    const seenIds = !fresh || fresh.error || !fresh.data ? null : new Set(fresh.data.map((loop) => loop.loop_id));
    setApproved((previous) => previous && { ...previous, modelCatalog: verified, version, prompt: promptNow, seenIds, reading: false });
  }
  useEffect(() => {
    if (approved && versions.isSuccess && !orderedVersions.some((v) => v.id === approved.agentVersion.id)) {
      approvalNumber.current += 1;
      setApproved(null);
      setApproval("edit");
      setCopyFailed(false);
      setJustCopied(false);
    }
  }, [approved, versions.isSuccess, orderedVersions]);

  function cancelApproval() {
    if (!buttons.cancel) return;
    approvalNumber.current += 1;
    setApproved(null);
    setCopyFailed(false);
    act("cancel");
  }
  // The copy waits for the read of Approve. After the copy the coding agent can start the Loop, and a read
  // that answers later could not tell the new Loop from the Loops of before.
  const canCopy = buttons.copyPrompt && !approved?.reading;
  async function copyHandoffPrompt() {
    if (!canCopy) return;
    const mine = approvalNumber.current;
    let failed = false;
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // The browser can refuse the clipboard (no permission, or no HTTPS).
      failed = true;
    }
    // The person canceled this approval while the clipboard write was not complete. The clipboard can hold the
    // handoff prompt of the old setup, so the page does not show a copy of the new setup.
    if (mine !== approvalNumber.current) return;
    setCopyFailed(failed);
    if (failed) return;
    // A second copy keeps the "copied" state, so the wait for the Loop does not start again.
    act("copyPrompt");
    setJustCopied(true);
    clearTimeout(justCopiedTimer.current);
    justCopiedTimer.current = setTimeout(() => setJustCopied(false), COPIED_MS);
  }

  // When the Loop of the viewer shows in the backend, the Loop page replaces this page.
  const waiting = approval === "copied";
  const started = waiting && approved ? startedLoop(myLoops.data ?? [], { agentId, slug, seenIds: approved.seenIds }) : null;
  const startedId = started?.loop_id;
  useEffect(() => {
    if (startedId) navigate(`/agents/${agentId}/loop/${startedId}`, { replace: true });
  }, [startedId, navigate, agentId]);
  // The page cannot see the new Loop while one of these requests fails.
  const waitError = me.error ?? myLoops.error;

  // "Get prompt" shows the handoff prompt below the setup card, which can be below the window. The page moves to it.
  const handoffPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (approval !== "prompt") return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    handoffPanel.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [approval]);

  const budgetLimit = budgetLimitText(budget);
  const builtInToggle =
    builtInCount > 0 || showBuiltIn ? (
      <button type="button" className="text-button small-link" onClick={() => setShowBuiltIn(!showBuiltIn)}>
        {showBuiltIn ? "Hide built-in evaluators" : `Show ${builtInCount} built-in Kitaru evaluators`}
      </button>
    ) : null;

  return (
    <div className="tab-page new-loop">
      <button type="button" className="back-link" onClick={() => navigate(`/agents/${agentId}/loop`)}>
        <ArrowLeft size={14} aria-hidden />
        Loops
      </button>
      <div className="form-header">
        <div className="detail-eyebrow">Loop / New</div>
        <h2 className="detail-title sans">Set up the loop</h2>
        <p className="detail-description">Fill in the setup, get the handoff prompt, and give it to your coding agent, which starts and runs the Loop.</p>
      </div>

      <div className="new-loop-version">
        <div className="setup-field">
          <label className="setup-label" htmlFor="loop-agent-version">Agent version</label>
          <select id="loop-agent-version" className="ev-select native-select setup-input" value={selectedVersion?.id ?? ""} disabled={approval !== "edit" || !latestId}
            aria-describedby={versionProblem ? "version-status" : undefined} onChange={(e) => {
              setSelectedId(e.target.value);
              setCatalogChanged(false);
            }}>
            {!selectedVersion && <option value="" disabled>Choose an agent version</option>}
            {orderedVersions.map((v) => <option key={v.id} value={v.id}>{versionLabel(v)}{v.id === latestId ? " (latest)" : ""}</option>)}
          </select>
        </div>
        {versionProblem && <p id="version-status" className="setup-hint" role="status">{versionProblem}</p>}
        {versions.isError && <button type="button" className="text-button" onClick={() => versions.refetch()}>Retry loading versions</button>}
      </div>
      <div className="setup-shell">
        <NewLoopSetupCard
          edit={{
            values: setup,
            rules,
            onChange: changeSetup,
            locked: setupLocked,
            nameTaken: taken,
            cohortVersions: cohortOptions.map((o) => ({ id: o.id, label: o.text })),
            evaluators: visibleEvaluators.map((e) => ({ id: e.name, label: `${e.name}@${e.latest_version}` })),
            evaluatorsFooter: builtInToggle,
            changes: CHANGES.map((f) => ({ id: f, label: CHANGE_FIELD_LABELS[f] })),
            changesFooter: displayedCatalog && (
              <CatalogSummary
                catalog={displayedCatalog}
                changed={catalogChanged}
                onRetry={catalog.isError ? () => catalog.refetch() : undefined}
              />
            ),
          }}
        />
        <div className="setup-footer">
          <div className="setup-footer-text">
            <span>Approve locks the setup. Cancel unlocks it for editing.</span>
            {budgetLimit ? <span>{budgetLimit}</span> : null}
            {approval !== "edit" ? null : problems.length > 0 ? (
              <span className="setup-problem">{problems[0]}</span>
            ) : runningLoops.isError ? (
              // Advice only: the backend refuses a name that is in use, so Approve stays available.
              <span>Could not check the name against the running Loops.</span>
            ) : null}
            {approval === "edit" && health.isError ? (
              <button type="button" className="text-button" onClick={() => health.refetch()}>Read the Evalve backend again</button>
            ) : null}
          </div>
          <div className="form-bar-actions">
            <Button variant="outline" disabled={!buttons.cancel} onClick={cancelApproval}>
              Cancel
            </Button>
            <Button variant="outline" disabled={!buttons.approve} onClick={approve}>
              Approve
            </Button>
            <Button disabled={!buttons.getPrompt || approved?.reading} onClick={() => act("getPrompt")}>
              Get prompt
            </Button>
          </div>
        </div>
      </div>
      {approval === "prompt" || approval === "copied" ? (
        <div className="panel handoff-panel" ref={handoffPanel}>
          <div className={approval === "copied" ? "handoff-body dimmed" : "handoff-body"}>
            <h2 className="section-title">Start the Loop</h2>
            <ol className="steps">
              <li>Copy the handoff prompt.</li>
              <li>Paste it into your coding agent with the agent project open. The coding agent starts the Loop with the Evalve MCP.</li>
              <li>This page opens the Loop when the Evalve backend has it.</li>
            </ol>
            <pre className="code-block prompt-preview">{prompt}</pre>
          </div>
          {approved ? <EvalveMcpInstall version={approved.version} /> : null}
          <div className="handoff-actions">
            <p className="handoff-status" aria-live="polite">
              {copyFailed ? (
                "Could not copy. Select the handoff prompt and copy it."
              ) : approval !== "copied" ? null : waitError ? (
                // The interval continues while the request fails.
                <>
                  <span className="setup-problem">Could not read your Loops ({waitError.message}).</span> The page tries again every {POLL_MS / 1000} seconds. If the error stays, sign in again.{" "}
                  <button type="button" className="text-button small-link" onClick={() => (me.error ? me.refetch() : myLoops.refetch())}>
                    Try again now
                  </button>
                </>
              ) : (
                "Waiting for your coding agent to start the Loop."
              )}
            </p>
            <div className="form-bar-actions">
              <Button variant="outline" onClick={() => navigate(`/agents/${agentId}/loop`)}>
                Back to loops
              </Button>
              <Button icon={justCopied ? Check : Copy} disabled={!canCopy} onClick={copyHandoffPrompt}>
                {justCopied ? "Prompt copied" : approval === "copied" ? "Copy prompt again" : "Copy prompt"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CatalogSummary({ catalog, changed, onRetry }: { catalog: ModelCatalogState; changed: boolean; onRetry?: () => void }) {
  return (
    <div className="setup-model-catalog">
      <div role="status">
        {catalog.kind === "loading" && <p className="setup-hint">Loading compatible models…</p>}
        {catalog.kind === "blocked" && <p className="setup-hint setup-problem">{catalog.message}</p>}
        {catalog.kind === "ready" && changed && <p className="setup-hint">The allowed models changed. Review the current IDs and approve again.</p>}
      </div>
      {catalog.kind === "blocked" && onRetry && (
        <button type="button" className="text-button small-link" onClick={onRetry}>Retry loading models</button>
      )}
      {catalog.kind === "ready" && (
        <>
          <p className="setup-label">Allowed models</p>
          <ul className="setup-model-ids" aria-label="Allowed models" tabIndex={0}>
            {catalog.ids.map((id) => <li key={id}>{id}</li>)}
          </ul>
        </>
      )}
      {catalog.checkedAt && <p className="setup-hint">Checked <time dateTime={catalog.checkedAt}>{formatDateTime(catalog.checkedAt)}</time></p>}
    </div>
  );
}

// Install help for the Evalve MCP, in the handoff panel. The handoff prompt sends a Teammate here when the
// coding agent has no `evalve_*` tools or an old version of them, so it is closed at first.
// - `version`: the full backend version of the approved setup.
function EvalveMcpInstall({ version }: { version: string }) {
  const commands = evalveMcpInstallCommands({ dashboardOrigin: window.location.origin, backendVersion: version }).join("\n");
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [feedback] = useState(() => createCopyFeedback({ write: (text) => navigator.clipboard.writeText(text), onChange: setCopyState }));
  return (
    <details className="setup-advanced">
      <summary>Install or update the Evalve MCP (v{version})</summary>
      <div className="handoff-install-body">
        <pre className="code-block">{commands}</pre>
        <p className="handoff-status">Run them in the agent project, set <code>KITARU_API_KEY</code>, then start the coding agent again.</p>
        <div className="handoff-install-actions">
          <Button variant="outline" icon={copyState === "done" ? Check : Copy} onClick={() => feedback.copy(commands)}>
            {copyState === "done" ? "Commands copied" : "Copy commands"}
          </Button>
          <span className="handoff-status" aria-live="polite">
            {copyState === "failed" ? "Could not copy. Select the commands and copy them." : null}
          </span>
        </div>
      </div>
    </details>
  );
}

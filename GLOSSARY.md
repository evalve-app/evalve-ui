# Evalve dashboard

A dashboard for the Kitaru server that shows agents, their sessions, experiments, and loops. It reads what Kitaru and the `kitaru-loop` skill leave on the server.

## Language

### Sessions

**Recorded session**:
A session that the agent produced from real use, not from a replay. A cohort holds recorded sessions, and each one is a case.
_Avoid_: Baseline session, original session

**Case**:
One recorded session in a cohort, used as a test input. Grids show one column for each case. Say "case" where an experiment or a loop replays the session. Say "session" where a page lists what a cohort holds. A backend Loop's pages and the Loop-rule words (such as Run, Applies, Mean pass^k) say "session".
_Avoid_: Test, example

**Replay**:
A session that re-runs one case, with or without a change. Its result session is the session that the replay produced.
_Avoid_: Re-run, rerun session

### Investigations

**Investigation**:
A named set of one agent's sessions that a person reviews one at a time. The person gives each session a verdict: acceptable, problematic, or uncertain.
_Avoid_: Review, audit

### Cohorts

**Cohort**:
A named set of recorded sessions for one agent, kept as numbered versions. An experiment replays a cohort version, not the cohort itself.
_Avoid_: Dataset, test set

**Cohort version**:
One fixed set of recorded sessions in a cohort. Adding or removing a session makes a new version. Its sessions are the cases.
_Avoid_: Snapshot, revision

### Evaluators

**Evaluator**:
A named check that scores one session and gives a result for it. Evaluators are kept as numbered versions. An experiment names the evaluators that score its replays.
_Avoid_: grader, metric, Judge (for an evaluator that asks no LLM)

**Judge**:
An evaluator that asks an LLM for its verdict.
_Avoid_: LLM evaluator, grader

**Judge cost estimate**:
The fallback cost that a Loop counts for a Judge evaluation without usable metered usage.
_Avoid_: evaluation cost, eval spend

### Experiments

**Experiment**:
One change to the agent, tested by one or more Runs. Kitaru uses the same term for the record that it stores.
_Avoid_: Round, lap, candidate

**Run**:
One replay of each session in the cohort version, with a verdict or an N/A from each selected evaluator. A Run of a backend Loop has no colour: it shows how many sessions passed, or that it is incomplete.
_Avoid_: attempt, green Run, red Run (for a backend Loop)

**Incomplete (a Run)**:
The condition of a Run that cannot be scored, because an evaluation is missing after an error. A Run of a Skill Loop is also incomplete when it did not finish.
_Avoid_: failed Run, red Run

**Open Run**:
The Run of a running Loop that has no result. A Loop has at most one.
_Avoid_: Run in flight, current Run, active Run

**Verdict**:
The pass or fail that an evaluation gives.
_Avoid_: score, result (for the pass or fail)

**N/A**:
An evaluation in which no result has a verdict.
_Avoid_: empty verdict, skipped

**Applies (an evaluator to a session)**:
An evaluator applies to a session when it gave a verdict for that session in every Run of the Control Experiment. Only a verdict of an evaluator that applies counts; a result that does not count is shown in grey.
_Avoid_: removed session, excluded session

**Provisional result**:
The result of one session in a Run that is not collected. It can change, and it decides nothing.
_Avoid_: partial result, streamed result

**Consistent pass**:
A session that passed in every Run of an Experiment.

**Inconsistent**:
A session that passed in some Runs of an Experiment and failed in the others.
_Avoid_: Mixed, flaky, unstable

**Consistent fail**:
A session that passed in no Run of an Experiment.

**Mean pass^k**:
The number by which a Loop judges an Experiment: the mean, over the sessions of the cohort, of the pass^k of each session. The Loop page and the Experiments tab show it as "Reliability score" ("Reliability" is the column of the Experiments tab).
_Avoid_: pass rate, score (for this number)

**Rigor**:
How much evidence a Loop needs before it accepts an Experiment: Low, Medium or High. It sets the number of Runs of each Experiment and the k of pass^k.
_Avoid_: level, success criteria, confidence, tier

**Target**:
The mean pass^k that an Experiment must reach to pass. It is fixed when the Loop starts, as a value or as an Improvement over Control. With an Improvement over Control, it is known when the Control Experiment is collected. When the Teammate gives neither, the Improvement over Control is 50%.
_Avoid_: threshold, goal

**Improvement over Control**:
The share of the Control Experiment's shortfall from a mean pass^k of 1.0 that the Target asks an Experiment to remove.
_Avoid_: delta, uplift, margin, gap

**Confirmation**:
The second set of Runs that an Experiment gets after it reached the target.
_Avoid_: validation, re-run

**Base**:
The Experiment on which a new Experiment makes its one change.
_Avoid_: parent, baseline (the Control Experiment is the base only when no Experiment did better), base SHA (the commit at which the branch of a Loop starts is the start SHA)

### Skill Loop words

These words belong to the pages of a Skill Loop only. A backend Loop does not use them.

**Green**:
A Run of a Skill Loop that finished, in which each case passed every gating evaluator.

**Red**:
A Run of a Skill Loop that finished and was fully scored, in which one case or more failed a gating evaluator.

**Phase**:
The role of a run inside an experiment of a Skill Loop: screen, trial, or confirmation.

**Pass rate**:
The share of cases that passed in a Skill Loop. For a run, a case passed when it passed every gating evaluator in that run. For an experiment, a case passed when it passed in every completed run of the experiment.
_Avoid_: Score, success rate, and "pass rate" for a backend Loop (say mean pass^k)

**Got worse**:
A case got worse when it passed in the control experiment and failed in a later experiment.
_Avoid_: Regression, regressed

### Loops

**Loop**:
An ordered collection of Experiments on one agent and one cohort version, which starts with the Control Experiment and stops when an Experiment passes or a limit is reached. Each Experiment after the Control Experiment tests one change and has a number, from 1.

**Loop owner**:
The Kitaru account that started a Loop.
_Avoid_: owner (alone), creator

**Skill Loop**:
A Loop that a loop skill ran on a Teammate's machine against Kitaru, with no state on the Evalve backend. The Evalve dashboard shows it read-only.
_Avoid_: legacy Loop, old Loop, local Loop

**Evalve backend**:
The Evalve service that owns the Loop rules and keeps the state of each Loop.
_Avoid_: Loop API, Loop state API, server

**Loop status**:
The state of a Loop that the dashboard shows: Running, Completed, Canceled, or Failed. The Evalve backend keeps the status of a backend Loop, and the dashboard shows it. The dashboard calculates no Loop status. A Skill Loop shows Completed, or "No result", which is not a Loop status.
_Avoid_: Stopped

**Outcome**:
The reason for which a Loop reached its end state. The dashboard shows it as text next to the Loop status, for example "Experiment 2 passed", "Budget reached" or "Canceled by the Loop owner". The Evalve backend gives the outcome of a backend Loop. A Loop gets its outcome when it leaves Running.
_Avoid_: result, end reason, stop reason

**Running**:
The Loop has not ended. A Loop that waits for the coding agent to send the next change is still Running.
_Avoid_: Needs change (as a status)

**Completed**:
The Loop reached an end: an Experiment passed, or a limit was reached. A completed Loop passed or did not pass. Its outcome says which end it reached.
_Avoid_: Finished, stopped, failed (for a loop that did not pass)

**Canceled**:
The Loop owner, or the coding agent of the Loop owner, canceled the Loop on purpose.
_Avoid_: Cancelled, stopped

**Failed**:
The Loop ended with an error and cannot continue, for example after two incomplete Runs in a row in the Control Experiment. The backend gives the reason.
_Avoid_: "Failed" for a loop that did not pass

**Wait limit**:
The longest time for which a Loop waits for a change, or for a choice of the Teammate, before it stops.
_Avoid_: idle limit

**Control Experiment**:
Experiment 0 of a Loop, which tests the agent with no change.
_Avoid_: baseline, Round 0

**Gating evaluator**:
An evaluator whose result decides if a case passed in a loop. A case passes a run only when it passes every gating evaluator.
_Avoid_: Gate evaluator, scoring evaluator

**Winner**:
The Experiment that passed. A Loop that did not pass has no winner. The Control Experiment can be the winner.
_Avoid_: Winning experiment, best Experiment (for an Experiment that passed)

**Best Experiment**:
The Experiment after the Control Experiment with the highest mean pass^k, when that mean is higher than the Control Experiment's. While a Loop runs, it is the base of the next change. A Loop that a limit ended reports it, and does not call it a winner.
_Avoid_: winner (for an Experiment that did not pass)

### Coding agents

**Coding agent**:
The AI assistant on a Teammate's machine that calls the Evalve MCP. "Agent" alone is the agent that a Loop tests.
_Avoid_: agent (alone), client

**Evalve MCP**:
The local tool server through which a coding agent runs Loops on the Evalve backend: it starts them, follows them, and reads their results. It is separate from the Kitaru MCP, which works with Kitaru's own records.
_Avoid_: Loop MCP, MCP server (alone), Kitaru MCP, Evalve server

**Handoff prompt**:
Text that the app writes for a person to paste into a coding agent. The app creates nothing; the coding agent does the work.
_Avoid_: "prompt" alone for this meaning. "Prompt" alone is the system prompt of the agent, which a loop changes. A button next to the handoff prompt can say "Get prompt" or "Copy prompt".

**Approved setup**:
The New Loop values that a Teammate locked with Approve. The handoff prompt carries them, and the coding agent starts the Loop with exactly these values or starts nothing.
_Avoid_: config, parameters, plan

**Blocker**:
The reason for which a coding agent does not start the Loop of an approved setup. It reports the blocker and starts nothing.
_Avoid_: refusal (Preflight refuses, and a refusal is one cause of a blocker), error

### Sign-in

**Device**:
A computer on which the Kitaru CLI asks to sign in to the server. A person approves the device in the dashboard, and then the CLI gets a token for that account. Say "approve", not "verify" (the word in the server API).
_Avoid_: Client, machine

**API key**:
A secret value that starts with `KITKEY_`. A coding agent sends it to sign in to the Kitaru server as the person who created the key. The Kitaru MCP and the Evalve MCP need one. The dashboard shows the value one time, when the person creates the key.
_Avoid_: Token, secret, access key

**Revoke**:
To remove an API key for good, so that it cannot sign in again. The server API calls this "delete". An inactive key is different: the Kitaru API turned it off, and it can turn it on again.
_Avoid_: Delete (in the UI), deactivate, disable

**Settings**:
The page where a signed-in person lists their API keys, creates a key, and revokes a key.
_Avoid_: Account page, profile, preferences

## Flagged ambiguities

- In the UI, "baseline" has one meaning: the "Baseline" row of the experiment grid, which scores the recorded session. Say "control experiment" for the experiment of a loop with no change, and "recorded session" for the session itself.
- "Trial" is a phase of a Run (see Phase), never a whole Run.
- Say "round" or "iteration" only to name a server experiment, or in the `Round N:` line of the loop protocol (`docs/loop-contract.md`).
- Do not call the Control Experiment a "baseline lap", "baseline audit" or "control group".
- "Canceled" is also the word for a Run that Kitaru canceled, and "Canceling" is the word while Kitaru cancels it. Do not say "Stopped" or "Stopping" for a Run.

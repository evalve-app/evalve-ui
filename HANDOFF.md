# Handoff: evalve dashboard

Written Nov 11, 2026. This hands off **building the UI**. Alyssa is keeping deployment and how the app is served, so none of that is your job. Ask her about anything here.

## What this is

`evalve-ui` is our own dashboard for the Kitaru server. It replaces Kitaru's bundled UI and adds a **Loop** tab. It is a React app with no backend of its own: every page calls Kitaru's API directly.

Open work is listed in order in [docs/todo.md](docs/todo.md). Start there once you've read this.

## Get the code and run it

The repo is https://github.com/evalve-app/evalve-ui (private, in the team org). `main` is the only branch so far.

```
git clone https://github.com/evalve-app/evalve-ui.git
cd evalve-ui
npm install
npm run dev
```

Open http://localhost:5173 and sign in with your Kitaru account. The dev server forwards `/api` to the Kitaru server in `KITARU_URL`: copy `.env.example` to `.env.local` and set it first.

Useful checks: `npm test` (Vitest unit tests, and Testing Library tests for design-system components), `npm run typecheck` and `npm run build`.

## Deployment is not part of this handoff

Alyssa owns it. All you need is `npm run dev`.

`evalve up` installs a deployed copy at `https://dashboard.<hostname>`, from the evalve-ui release pinned in evalve-deploy (ADR 0007). It changes only when a new release is tagged and pinned, so it is usually behind the code. Check your work on localhost, not there. Leave `scripts/deploy-dashboard.sh` and `scripts/remote-install.sh` alone.

## What's built

| Page | Route | Notes |
| --- | --- | --- |
| Sign in | `/login` | |
| Approve a device | `/devices/verify` | The page that `kitaru login` opens. A signed-in person approves the device, and then the CLI signs in. Not tested yet with a real `kitaru login` |
| Agents | `/agents` | Card grid and search. "New agent" gives a handoff prompt for a coding agent; it does not create anything |
| Sessions | `/agents/:id/sessions` | Server search, version filter, evaluator columns, load more. "New cohort" gives a handoff prompt; it does not create anything |
| Session detail | `/sessions/:id` | Steps on the left, detail on the right. A replay links back to its recorded session, experiment and loop |
| Investigations | `/agents/:id/investigations` | Read-only list: status, how many sessions have a verdict, last change. "New investigation" gives a handoff prompt; it does not create anything. A row opens the investigation at `/agents/:id/investigations/:investigationId`: the landing page, then `/review` (one session at a time, starting at session 1, with its steps, questions, saved answers and notes) and `/summary` (verdict counts and a "resume investigation" handoff prompt). Answers, notes and verdicts are saved to Kitaru: an answer saves when its box loses focus, a note from the "Annotate" button on a step or from the Notes tab, and a verdict when it is picked. Next waits for a verdict; Skip does not. A verdict moves the investigation to in progress, and to completed when every session has one. Your own notes can be edited or deleted. An unknown or deleted id shows "Investigation not found", and an unknown stage goes to the landing page |
| Cohorts | `/agents/:id/cohorts` | Read-only list: newest version, session count, last change. A row opens the cohort page at `/cohorts/:cohortId?version=N`, which lists the sessions in one cohort version. "New cohort" gives a handoff prompt; it does not create anything |
| Experiments | `/agents/:id/experiments` | List, plus run results at `/experiments/:experimentId`. For the names of backend Loops in the labels, the list calls `GET /evalve/v1/loops` |
| Loop | `/agents/:id/loop` | List, New Loop form (compatible model IDs for the selected agent version, Rigor, a Target relative to the Control Experiment, optional overrides, Experiment limit, workload preview and draft PR opt-in), the Loop page (setup, Experiments, Final results and linked Experiment evidence, the Run selected for the next Experiment and Judge spend; a Skill Loop has Results, Final results and Agent diff), compare Experiments. On the page of a running backend Loop, the Loop owner gets "Cancel Loop", which asks one time. Not tested yet with a real cancel. The header of a running Loop on Fargate shows the message of the backend while its Loop task starts or did not start, and "N of M Replays claimed" for the open Run (from the Kitaru jobs of the Run). See below |
| Evaluators | `/evaluators` | Read-only list of all evaluators: name, description, scope (one agent or all agents), latest version. Click a column header to sort. A row opens nothing. "New evaluator" gives a handoff prompt; it does not create anything |
| Workers | `/workers` | Read-only list of the live workers (the server leaves out workers that stopped sending heartbeats): status, claims, platform, last seen. Reloads every 15 s. Click a column header to sort. A row opens nothing |
| Jobs | `/jobs` | Read-only list of the 50 newest jobs: kind, status, created, duration, first line of the error. Filter by status or by experiment run id. Open a row to see why a job failed: the traceback and the failing task. Reloads every 15 s. Nothing cancels a job |
| Settings | `/settings` | The API keys of the signed-in person: name, status, created, last used. "Create key" makes a key and shows its value one time, with "Copy key". "Revoke" asks one time, then deletes the key. Not tested yet with a real key |

**Placeholders:** none. Every route in the nav has its page.

**CLI login page:** `/devices/verify` is built. Alyssa needs it before the app can replace the Kitaru UI, so tell her. It is not tested yet with a real `kitaru login`.

The app is almost read-only. The only calls that change anything are sign in, sign out, "Approve device" on the CLI login page, "Cancel Loop" on the Loop page, saving answers, notes and verdicts, and editing or deleting a note on the investigation review page, and "Create key" and "Revoke" on the Settings page.

### New Loop form (sc-684, sc-710, sc-714)

The form selects the latest available agent version on first load and keeps the selection when a newer version appears. Approve verifies the selected ID and pins the backend reference `<agent ID>@<version number>` in the handoff prompt, on the line `Agent version`. If the version becomes unavailable, the teammate can choose and approve a replacement with the other fields preserved.

With **Model** selected, New Loop reads the catalog for the selected agent version UUID and shows the exact compatible IDs in catalog order and when discovery checked them. Approve reads the catalog again and locks the IDs if the ordered list matches. If the list changes, the teammate reviews the new IDs and approves again. Missing, stale, unavailable, and empty catalogs block approval and show the reason. A failed request shows **Retry loading models**, which reads the catalog for the same version and keeps the filled setup. The teammate can switch versions or explicitly choose prompt changes only. The selected change scope persists across catalog reads and version changes.

The section "When an Experiment passes" selects the Rigor: Low, Medium (the default) or High (sc-703). The summary under the cards previews the n and k that the backend gives that Rigor for the cohort size (`rigorRuns`, a copy of the backend's `rigor_runs`), and the Target: by default, an Experiment must close a share of the Control Experiment's shortfall from 100%, which the Rigor gives: 50% for Low, 75% for Medium and 90% for High (sc-708). Advanced settings can override n, k and the Improvement over Control, or set an absolute Target in its place. The handoff prompt always has the `Rigor` line and one Target line, and has the `n` and `k` lines only when the teammate entered them, so that the backend applies its defaults. The Loop page shows the Rigor with "set by hand" for an n or k that differs from the table, and the Target as absolute or as Control + the Improvement over Control. A Loop stored before the Rigor shows its n and k alone. The Experiment limit starts at six, and the workload preview includes Control and possible confirmation Runs. Approve locks the reviewed settings as the approved setup; it makes no write to the backend.

**Create a draft PR** is off by default. Clearing **System prompt** clears and disables the checkbox. With the checkbox selected, the handoff prompt has the line `Draft PR: yes`. A Winner with a prompt change can get a draft PR for review. An unchecked setup has no such line.

**The handoff prompt is plain text** (`buildEvalveLoopPrompt` in `src/lib/evalveLoopHandoff.ts`). It has four parts:

1. One fixed first paragraph. The Evalve MCP recognizes the Handoff path by its words ("Start this approved Evalve Loop", "I approved this setup in New Loop"; `HANDOFF` in `evalve-mcp/src/evalve_mcp/server.py`). Change the two together.
2. The version line, "Needs Evalve MCP v0.10. …", with the major and minor number of the backend version that the page read at Approve. Approve reads `GET /evalve/health` again, because the page can be open during a backend upgrade. If that read fails, the setup unlocks and the page offers "Read the Evalve backend again". If the `evalve_*` tools are missing or a reply starts with a version warning, the coding agent starts nothing and sends the teammate to the install commands on the New Loop page.
3. The approved setup has one labeled line for each value. The order is `Loop name`, `Agent version`, `Cohort version ID`, `Evaluators`, `Allowed changes`, `Allowed models`, `Rigor`, `n` and `k` (only overrides), `Improvement over Control` or `Target` (exactly one), `Experiment limit`, `Budget (USD)`, `Draft PR` (only when checked) and `Hypothesis` (last, when supplied). A line break in the Loop name or Hypothesis becomes a space so the value stays on one labeled line. The coding agent omits parameters whose lines are absent.
4. The reference line, "For reference, not a value to send: …": for a relative Target, the Target example for a Control of 60%, then the Runs and k that the Rigor gives for the cohort.

The `Allowed models` line holds a compact array of the approved IDs, or `[]` for prompt-only setups. The procedure is in the tool guidance of the Evalve MCP (sc-711). It covers values outside the approved setup, polling, reporting the Outcome, the draft PR, and how the coding agent handles a refused start. The version line replaces the checks that the tools accept `rigor`, `improvement_over_control` and `draft_pr`. The fixtures in `src/lib/__fixtures__/loop-handoff-*.txt` show four setups.

**Install help.** Below the handoff prompt, the handoff panel has a disclosure that is closed at first: "Install or update the Evalve MCP (v0.10.0)", with the full backend version of the approved setup. It holds the two commands (`uv add …@v<version>…` and `uv run evalve-mcp setup --server <origin>/evalve`), one sentence about `KITARU_API_KEY`, and the outline button "Copy commands". "Copy prompt" stays the one primary button. The disclosure does not dim after the copy of the handoff prompt. After the copy, the button says "Prompt copied" for two seconds and then "Copy prompt again": the install commands replace the handoff prompt on the clipboard, so the teammate can copy it a second time. A second copy does not start the wait for the Loop again.

### Loop evidence and spend (sc-251)

The Loop detail shows the backend-selected Run while the coding agent is preparing the next
Experiment. Failed Replays load on demand, with the remaining count on each page. The evidence
shows the exact input, reply and evaluator explanations with a link to the Replay session.
The Experiment detail shows the chosen Base and its rationale. The Loop list and detail
distinguish metered Judge spend from Judge cost estimates.

### Loop results (sc-685)

The Loop list shows the reliability scores of Control and the confirmed Winner from the list response. The Winner column uses the initial score. The Loop detail page keeps the initial and confirmation scores separate. A Loop that ends at a budget or Experiment limit shows Stopped. The Spend column shows the accounted spend of the budget, the amount that the budget is checked against (sc-704). A tooltip gives the metered Judge cost, the Judge cost estimate, and the number of evaluators whose Judge cost is unknown.

Loop details shows the saved settings in one compact, read-only view, including the fixed target and **Create a draft PR**. The header checks backend status when the first-change countdown expires. The Experiments table links to read-only pages for Control and each Experiment. These pages show the model, prompt, session costs and evaluator evidence.

### Draft PR results (sc-682)

When an opted-in Loop passes, Final results shows that it is waiting for the Loop owner's coding agent, the opened draft PR with its GitHub link, branch and commit, or the reason there is no draft PR. A failed attempt also says when the coding agent will try again. The Loop page keeps reading the backend every four seconds while visible until it receives `opened` or `not_created`. The final Confirmation Run's collection time keeps the end time and duration stable as reports arrive.

## The Loop tab

**The dashboard never runs a loop. It reads one, and the Loop owner can cancel a running backend Loop ("Cancel Loop" on the Loop page).** Loops are run by a coding agent using the `kitaru-loop` skill (https://github.com/alyssa43/loop-skills). The full contract is in [docs/loop-contract.md](docs/loop-contract.md). The short version:

- **A loop is a set of experiments** named `<prefix>-round-0`, `<prefix>-round-1`, and so on. The UI calls a round an "experiment". Round 0 is the control experiment, with no change. Each later experiment makes one change. The code names an experiment in a loop `lap`.
- **The New Loop page produces a handoff prompt with the approved setup.** Paste it into a coding agent in the agent's project. The coding agent starts the Loop with the Evalve MCP (`evalve_loop_start`). The page reads the backend version (`GET /evalve/health`), the selected agent version's catalog (`GET /evalve/v1/agent-versions/{agent_version_id}/model-catalog`), and the Loops used to check the name and wait for the new Loop (`GET /evalve/v1/loops`).
- **Five statuses:** Running, Completed, Canceled, Stopped, Failed. The dashboard calculates the status. A loop with no stop result and no activity for 10 minutes shows Failed if its newest run failed, and Stopped in all other cases.
- **The rules live in two places:** the skill's `loop.py` and our port in `src/lib/loopRules.ts`. If one changes, change the other.

### MVP and Post-MVP switch

The switch sits at the top right of the loop list and the loop page. It is saved per browser and starts on MVP. The New Loop page has no switch and does not read the saved mode: it has one form, for a Loop on the Evalve backend. The switch changes what is shown, not the data.

| | MVP | Post-MVP |
| --- | --- | --- |
| Score | Plain pass rate | Mean pass^k |
| Runs per experiment | 1 | Several trials, plus a confirmation round |
| Loop page | A backend Loop: the read-only setup card, the Control target, the Experiments section (each Experiment opens its detail panel) and Final results. It no longer shows Results or Agent diff. A Skill Loop: the setup card, then Results, Final results and Agent diff | Grid of experiments with compare checkboxes, four stat tiles, trend line |

MVP uses the same skill with one trial per experiment and k = 1, so no second runner is needed.

### The loop page in the MVP view

The page shows the header, then the setup card, then its sections in one column. Each of these is one component in `src/pages/agent/loop/`. A backend Loop has Experiments and Final results; a Skill Loop has Results, Final results and Agent diff. The text and the numbers of Experiments come from `src/lib/loopExperiments.ts`, with no calculation of the page: the backend Loop page does not read the results of the Kitaru runs, and Kitaru gives only the names and the order of the cases. The text and the numbers of Results and Agent diff come from `src/lib/loopResults.ts`. Final results comes from `src/lib/loopEnd.ts` for a backend Loop, and from `src/lib/skillLoopResults.ts` for a Skill Loop. The fields of the setup card come from `src/lib/loopSetup.ts`.

| Section | Shows | When |
| --- | --- | --- |
| Setup card (`SetupCard.tsx`) | The setup of the loop, read-only, in two columns. Left: "Basics" (name, hypothesis, cohort version with its number of cases) and "Gating evaluators". Right: "What may change", "Success" ("Consecutive green runs") and "Stopping" ("Maximum total runs", "Loop budget"). The fields come from the `Evalve loop:` line of the control experiment. A loop that the old skill made shows the fields that its `Loop settings:` line carries. A field that the loop does not carry shows "—", never a default value. The Post-MVP view shows the row of rule chips instead of the card | Always, when the loop has experiments |
| Experiments (`ExperimentsSection.tsx`) | For a backend Loop, one row for each Experiment, from the Loop detail of the backend: its mean pass^k as two decimals ("Run x of n" before its first n complete Runs, and "· confirmed 0.88" after a confirmation), "Base: Experiment N", the field that it changed, its change, and a badge for its state (Running, Confirming, Passed with "★ Winner", Did not hold in confirmation, Below target, Incomplete; the Control Experiment has no "Below target", and gets "★ Winner" when the Loop ended as `already_passing`). When the Loop needs a change, a "Suggested base" tag marks the recommendation from the backend. The "Sessions" column has one square for each session: Consistent pass, Inconsistent, Consistent fail, grey for Not counted, and an empty outline before the group is known; a legend names them. "Show detail" opens the detail of the Experiment: the field that it changed ("System prompt" or "Model", with the proposed model as a tooltip; from `proposed_edit`, or for an older Experiment the fields of its override that differ from its base), its model ("old → new" when it changed the model), its system prompt as a diff against its base (the base's override, or the Control prompt and Control model of the Loop settings when the base is the Control Experiment; with no Control prompt, the prompt in full and the note "The Control Experiment's prompt is not known yet"; the diff is built when the detail opens, and a changed block too long to compare line by line, above about 1000 by 1000 lines, shows as removed lines and then added lines, with "too long to compare line by line" in the count line), "Sessions that did worse" by case name (not for the Control Experiment), the cost of each session next to its cost in the Control Experiment ("$0.420 · 6 Runs \| Control $0.300 · 5 Runs", from the backend's totals, with no division), and for the Control Experiment "Removed: name — reason" for each evaluator that it removed. "Show runs" opens one row for each Run: "x of y sessions passed", or "Incomplete" with the run error or the number of sessions with no score, or "Running" for a Run with no result ("Running, x of y sessions scored" for the open Run of a running Loop, when the backend gives Provisional results for it), and "Confirmation" on the Runs after the first n complete Runs. Each Run row has one column for each gating evaluator, with one square for each session, from the `sessions[].evaluations` of the Run: green for a pass, red for a fail and for an N/A where the evaluator applies, grey when the result does not count, and hatched when the Run could not score the session; a second legend above the table names them (Pass, Mixed, Fail, Not counted, No score, Pending), and it shows always, also while no Run row shows. The open Run of a running Loop has one square for each session of the Experiment, from the `provisional` of the Run: an empty square with a dark grey outline ("Pending" in the legend) until the session has a Provisional result, then the colour of that result. A Run with no result of a Loop that is not running has no squares. After the Control Experiment, the column of an evaluator that the Control Experiment removed shows "Removed after the Control Experiment". When "Show runs" opens, the page loads the evidence of each of those Runs that has a result (`GET /evalve/v1/loops/{loop_id}/experiments/{experiment}/runs/{run}`), and again each time the Control Experiment completes another Run, because those Runs decide which evaluations count; each square then opens the result session of its replay in a new tab; until then a square has no link, and a square of the open Run never has one | A backend Loop with Experiments |
| Results (`ResultsSection.tsx`) | For a Skill Loop, one row for each experiment, one column for each gating evaluator, and a "Pass rate" column. The head shows the state of the loop, and a legend row is below it. A cell has one square for each case, across the completed runs of the experiment: passed every run, mixed, or failed every run. "Show runs" opens one row for each completed run, in the same columns. A square in a run row opens the result session of its replay. A square in an experiment row opens it only when the experiment has one completed run. A footer says what "Show runs" lists and names the status words | Always, when the loop has experiments |
| Final results (`FinalResultsSection.tsx`) | For a backend Loop, the numbers of the Evalve backend, with no calculation of the page: after `passed`, the winner with the mean of its first n Runs and of its confirmation Runs; after `already_passing`, the mean of the Control Experiment and the target; after `max_experiments` or `budget_reached`, the best Experiment and the Control Experiment with the Runs behind each mean (not a winner), or that no Experiment did better, or that no Experiment finished all of its Runs. Then the sessions that did worse than in the Control Experiment, "Experiments", the duration, and the note "Nothing was changed in your agent". A Canceled or Failed backend Loop shows "The Loop did not finish" with the reason. A Skill Loop shows the section as before: one card for each gating evaluator, "Got worse" and its best experiment | A backend Loop at an end state. A completed Skill Loop |
| Agent diff (`AgentDiffSection.tsx`) | The title "Agent diff · Control → Experiment N" with a "system prompt" badge, the full system prompt as a diff from the agent's own prompt to the prompt of the winning experiment, one line with the numbers of added, removed and unchanged lines, chips for what did not change, "Copy diff" (the one primary button of the page), and the note "Apply it yourself". When the control experiment is the winning experiment, the title names only "Control", and the note says that there is nothing to apply | A Skill Loop with a winning experiment |

- **The "before" prompt** comes from the first LLM step of the recorded session of the first case. If that session gives no prompt, the section shows the prompt of the winning experiment in full, with a "Copy prompt" button.
- **An experiment with several runs** shows each completed run in the Results table. Final results of a Skill Loop still uses its first completed run. Agent diff reads only the change of the winning experiment, not a run.
- **The aggregates call of the server lists results for only the 50 most recent replays of a run.** For a run with more, the dashboard loads the evaluations of the other replays itself (`src/lib/runAggregatesQuery.ts`), so the Results table and the run page show every case. It finds such a run by its replay total (`progress.total`) once the run has finished, not only by the counts of evaluations: a replay with no evaluation is in no count, and it shows as No score. This takes two or three more calls for each such run. The dashboard loads 999 replays of a run at most (`RUN_REPLAY_LIMIT` in `src/api/client.ts`). A run with more shows "Results for 999 of 2,000 cases" on the experiment list and the run page: the cases that passed every evaluator, and the count of each evaluator, are counted on those.
- **The run page has one result card for each evaluator version and result name.** Kitaru groups the evaluations of a run by data type too, so an evaluator that gives a verdict for some sessions and "unscored" for others comes as two groups. `mergeByEvaluator` (`src/lib/runAggregates.ts`) joins them in `loadRunAggregates`, so every page, the Skill Loop results too, gets one group for each evaluator. Two evaluators that return the same result name stay two cards.
- **A card shows each case in one of four states** (`caseState` in `src/lib/experiments.ts`), with the words and the looks of the Loop page: Pass (green), Fail (red), Not counted (grey: the evaluator gave a result with no verdict, such as "unscored") and No score (hatched: the session has no evaluation of this evaluator version). The card title is the evaluator name, with "result name · v1" below it, and the cards are in alphabetical order of evaluator name.
- **The score of a card counts the cases with a verdict only:** "2/4 · 50% passed" for 2 passes, 2 fails and 6 not counted. With no verdict, it reads "0/0 · No scored sessions". Below the squares, "Failed" lists the fails only, and "Not counted" and "No score" show when they have cases.
- **The cards of an experiment that belongs to a Loop show the session results of the Loop**, so they agree with the Loop tab. The experiment name (`evalve-<loop id>-exp-N`) gives the Loop; the page loads it with `loopQuery`, the query of the Loop tab, and finds the Loop run with the same Kitaru run id (`src/lib/loopSessionResults.ts`). Each square is the square of the Loop tab (`runSquareState`): a result counts only where the Control experiment decided that the evaluator applies (ADR 0010), and an N/A where it applies is a fail. The cards show a skeleton until the backend collects the run, a few seconds after it ends, and the alert "Could not load the session results of this run" when the Loop does not load. An experiment of a Skill Loop has no Loop in the backend, so its cards show each result as the evaluator returned it. **The Loop adds its numbers when it has them.** When the Loop does not load (after three tries; a Loop that the backend does not have is not retried), or does not list the run (a run started outside the Loop, from Kitaru), the cards show the results as the evaluators returned them, with a note that says why; the Experiments tab does the same, with "Loop not available" or "Not a run of the Loop". A failed reload after good data keeps the data. Refresh reloads the Loop, the replays, the results of the cards and the cost, so a failed read can retry; a failed reload after good data keeps the data, with no error over it.
- **Kitaru's results follow the Loop's rule for an incomplete run** (experiments with no Loop, and the fallback; `kitaruRunLine` in `src/lib/experimentRuns.ts`). A session with no score (its replay failed or was canceled, or an evaluator wrote no result for it) shows as a hatched No score square, out of the score; before PR #105 it was a red Fail. A run with such a session, or a run that failed or was canceled, is **Incomplete**: its run line on the Experiments tab reads "Incomplete · 2 sessions have no score", the Loop page's words, and the run page says so above the cards. As on the Loop, an incomplete run is not a final result. The run page of an experiment of a Loop shows the same box when the Loop marked the run Incomplete, with the Loop's reason. A run with no result at all reads "No results", with the note of the fallback when there is one.
- **The Experiments tab shows the numbers of the Loop for an experiment of a Loop**, as the Loop page and the result cards do. While a Loop of the list runs, the tab also reads the experiments (every 4 s) and the runs (every 3 s) again, so a run or experiment that the Loop starts shows up with its new score (`runsPollInterval`). It loads each Loop of the list once, with the query and the poll of the run page: one call per Loop, each with the whole Loop, and a failed call is tried three more times (1 s, 2 s, 4 s) before "Loop not available". With many Loops the Loop rows fill in slowly; that is left for later (`docs/todo.md`). The "Reliability" column shows the reliability score of the experiment, as the Loop page shows it ("67%", or "Run 2 of 4" before its first n complete Runs), with "±N pts vs control": the change from the reliability score of the Control experiment (`experimentReliability` in `src/lib/loopSessionResults.ts`). Under it, "Latest run failed: …" names the evaluators with real fails in the latest finished run; with none, an Incomplete run reads "Latest run incomplete · 8 sessions have no score", not "passed" (`latestRunText`). "Show runs" gives each run the text of the Loop page ("2 of 3 sessions passed", or "Incomplete"), then "· 7 not counted" when sessions do not count, a "Confirmation" label after the first n complete Runs, and for each evaluator the passed cases over the cases with a verdict, from the squares of its card ("2/4", "0/0" with none). A run that the backend has not collected yet shows the words of the Loop page while the Loop runs: "Running, 4 of 10 sessions scored" from its Provisional results (`loopRunningText`), or "Running"; once the Loop has ended, "The Loop has no session results for this run.", as on the run page. The run page shows the same line, with "The result cards show when the Loop collects this run.", in the place of the cards, never Kitaru's cards.
- **An experiment with no Loop has no reliability score**, so its "Reliability" cell shows "—", with "Latest run failed: …" under it. Its run lines count the results that Kitaru gives (`kitaruRunLine` in `src/lib/experimentRuns.ts`): a session that one evaluator wrote no result for has no score, also next to a pass or a fail, as on the Loop ("a missing result is not an N/A"), so the run is Incomplete; else it fails when one verdict is a fail and passes when one is a pass; a session where each result has no verdict (N/A) is "not counted". Unlike the Loop, there is no Control to say where an evaluator applies, so an N/A never becomes a fail, and an evaluator that wrote no result in the whole run is not known to be missing.
- **The run list of the run page shows no score.** Each run shows its number, its time, and "Running" while it runs. The score of each evaluator is on its card.
- **A run that a Loop starts has no scores for the recorded sessions.** Its result card on the run page shows this run alone, with a note in the place of the Fixed, Regressed and Still failing lists. For a run that has them (started from Kitaru with a baseline mode), the Baseline row and the ±pts change count the same cases as this run: the cases that this run scored and whose recorded session has a verdict (`baselineComparison` in `src/lib/experiments.ts`), on the card and on the Experiments tab. Counting the Baseline over all cases gave "3/10 · 30% → 2/4 · 50%, −10 pts". On the card, "This run" counts the same cases too, and when some scored cases have no verdict for the recorded session, a note gives their number and this run's own score. Fixed, Regressed and Still failing count only the compared cases; the others are under "Not compared", and the Baseline square of a recorded session with no verdict is grey or hatched, not a Fail. The Experiments tab shows passed ÷ scored, so it shows the ±pts only when every scored case has a verdict for its recorded session.
- **The Post-MVP view and the compare page did not change.** The grid of experiments, the stat tiles, the trend line and the compare card are in `LapViews.tsx`.

### One hard-coded loop

`day-30-refunds` is the only real loop on the server. It ran before the skill saved its rules to the server, so its rules and its "Completed" status are hard-coded in `KNOWN_LOOPS` in `src/pages/agent/loop/useLoop.ts`. Remove the entry once a loop's round 0 carries the `Loop settings:` line.

## Things that will trip you up

- **Every API call needs the CSRF header.** `src/api/client.ts` and `src/api/evalve.ts` add it for you. A raw `fetch` without it gets a 401.
- **The sign-in ends after 1 hour.** A "Sign in again" dialog opens over the page, and the page keeps its state. The dialog also has "Sign out". After the sign-in, the dialog stays open until the page shows the account of that sign-in. A sign-in with a different account starts the page again with no data and no state of the account before. A read that got a 401 waits, and continues after the sign-in. A call that changes data ("Run again", "Approve device", "Cancel Loop", "Create key", "Revoke") is not sent again: do the action again. The logic is in `src/lib/signInGate.ts`.
- **The experiment page has no "Run again" button.** It did not work: it sent two baseline settings that Kitaru 0.30.0 rejects together, and a Loop does not count a run that it did not start. A Loop runs its experiments itself (sc-785).
- **Session number is not searchable on the server.** A `#371` search filters the rows already loaded.
- **Empty states have a preview switch.** Account menu (top right) → "Preview empty states". A pill in the top bar shows when it's on.
- **After a file changes, the browser console may show old Vite reload errors.** Reload the page before trusting them.

## Design rules

Fonts, colors and the logo come from the Evalve Design System (`src/design-system/`). Beyond that:

- Use tokens (`var(--…)`) only. No raw colors in `src/app.css`.
- Light mode is the default.
- One blue primary button per view. Orange is for the brand mark only.
- Flat cards with a border. No gradients.
- A status dot always sits next to a label, never alone.

## Where things are

| Path | What |
| --- | --- |
| `src/App.tsx` | Routes and the top bar |
| `src/api/client.ts` | Every Kitaru call the app makes |
| `src/api/evalve.ts` | The client for the Evalve backend. The Loop list and the Loop page read Loops with it, the Loop page cancels a Loop with it ("Cancel Loop"), and the New Loop page reads the backend version, the Loop list and the selected agent version's model catalog |
| `src/pages/` | One file per page; `agent/loop/` is the Loop tab |
| `src/pages/agent/loop/useLoop.ts` | Loads one loop and works out the experiments of the loop (`laps`), scores and status |
| `src/lib/signInGate.ts` | What a 401 does: the "Sign in again" dialog, and the reads that wait for the new sign-in |
| `src/lib/loopExperiments.ts` | What Experiments shows for a backend Loop, from the Loop detail of the backend and the evidence of the Runs that show |
| `src/lib/loopResults.ts` | What Results and Agent diff of the loop page of a Skill Loop show in the MVP view |
| `src/lib/loopEnd.ts` | What Final results shows for a backend Loop, from the numbers of the backend |
| `src/lib/skillLoopResults.ts` | What Final results shows for a Skill Loop |
| `src/lib/loopSetup.ts` | The fields of the setup card of a loop, and the problems in the rules of a new loop |
| `src/lib/loopRules.ts` | The skill's pass and stop rules, ported |
| `src/lib/sessionNodes.ts` | Turns a session's raw steps into readable ones |
| `docs/kitaru-ui-route-map.md` | Which API calls each Kitaru page makes. Use it when building a new page |
| `scripts/build-tokens.mjs` | Regenerates `tokens.css` from `tokens.json` (`npm run gen:tokens`) |

## Not tested

- A real one-run-per-experiment (MVP) loop. None exists on the server yet.
- The three sections of the loop page with real data. They were checked in a browser only with a mock API.
- The setup card with real data, and the shape of the `Evalve loop:` line on the server. The shape comes from the retired runner, kept at the loop-skills tag `evalve-loop-0.1.0`. The card was checked in a browser only with a mock API.
- The Loop task message ("The Loop task did not start (start 2 of 3 failed): …") and "N of M Replays claimed" with a real Loop on Fargate. They were checked with unit tests, and in a browser only with a mocked API (sc-474). The end-to-end story (sc-298) can be that check.
- "Cancel Loop" with a real running Loop. It was checked in a browser only with a mock API. A real cancel needs a running Loop, which spends money, so a person must do it by hand.
- The "Sign in again" dialog with the Kitaru server. It was checked in a browser only with a mock API, because the Kitaru server did not answer.
- Session page: a failed session, a running session, and agents not built on openai-agents. Anything it can't read as text falls back to raw JSON.
- The budget stop and metric gates are not ported, so a loop that reached its budget in the skill shows "Stopped" or "Failed" after 10 minutes with no activity.

## Loose ends outside this folder (Alyssa's, listed so you know they exist)

- **loop-skills:** `kitaru-loop/scripts/loop.py` has an uncommitted change that makes round 0 save the loop's rules to the server (`settings_line`). It compiles but has not run in a real loop. Alyssa needs to review and commit it.
- **Kitaru server:** an unused tag `loop-day-30-refunds` is left over from an earlier approach. It is harmless.

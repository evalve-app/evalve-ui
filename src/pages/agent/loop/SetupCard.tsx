import { useId, useState, type ReactNode } from "react";
import { Checkbox, Input, RadioCardGroup } from "../../../design-system/components";
import { ABSENT, draftPrAvailability, exampleTargetPercent, EXAMPLE_CONTROL_PERCENT, RIGOR_LABELS, RIGOR_TARGET_SHARE, rulesSummary, savedRigorText, savedTargetText, type NewLoopRules, type Rigor, type SetupFields, type SetupValues } from "../../../lib/loopSetup";
import type { LoopDetail } from "../../../api/evalve";
import type { ChangeField } from "../../../lib/loops";

// An item that a person can select in the editable card.
export type SetupOption<Id extends string = string> = { id: Id; label: string; help?: string };

// The editable state of the card: the values, the items to select from, and
// the function that takes a change.
export type SetupEdit = {
  values: SetupValues;
  rules: NewLoopRules;
  onChange: (change: Partial<SetupValues>) => void;
  locked?: boolean; // after Approve: the card is dimmed and refuses edits
  nameTaken: boolean;
  cohortVersions: SetupOption[];
  evaluators: SetupOption[];
  evaluatorsFooter?: ReactNode; // below the list of gating evaluators
  changes: SetupOption<ChangeField>[];
  changesFooter?: ReactNode;
};

// - `caseCount`: the size of the cohort version, to tell an n or k set by hand. Null while the cohort loads.
export function LoopSetupDetails({ fields, setup, caseCount }: { fields: SetupFields; setup: LoopDetail["setup"]; caseCount: number | null }) {
  const titleId = useId();
  const rigor = savedRigorText(setup, caseCount);
  const details = [
    ["Agent version", setup.agent_version ?? ABSENT],
    ["Cohort", fields.cohort],
    ["Evaluators", fields.gatingEvaluators.join(", ")],
    ["Allowed changes", fields.changes.join(", ")],
    // A Loop stored before the Rigor shows its n and k alone.
    ...(rigor ? [["Rigor", rigor]] : [
      ["Runs per Experiment", fields.rules?.n ?? ABSENT],
      ["Reliability attempts", fields.rules?.k ?? ABSENT],
    ]),
    ["Target", savedTargetText(setup)],
    ["Experiment limit", fields.rules?.maxExperiments ?? ABSENT],
    ["Loop budget", fields.budget],
    ["Create a draft PR", setup.draft_pr ? "Yes" : "No"],
  ];
  return (
    <section className="panel loop-setup-summary" aria-labelledby={titleId}>
      <h3 className="panel-title" id={titleId}>Loop details</h3>
      {setup.hypothesis ? <p className="field-hint">{setup.hypothesis}</p> : null}
      <dl>
        {details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}

export function SetupCard({ fields }: { fields: SetupFields }) {
  return (
    <fieldset className="setup-card" disabled aria-label="Loop setup">
      <div className="setup-col">
        <Section title="Basics" hint="A hypothesis names the failure and its suspected cause. It is stored on every experiment. The cohort version stays the same for the full loop.">
          <Field label="Name"><Input className="setup-input" readOnly value={fields.name} /></Field>
          <div className="setup-field">
            <span className="setup-label">Hypothesis</span>
            <p className="ev-input setup-input setup-text">{fields.hypothesis}</p>
          </div>
          <Field label="Cohort version"><Input className="setup-input" readOnly value={fields.cohort} /></Field>
        </Section>
        <Section title="Gating evaluators" hint="Evaluators that return pass or fail. A case passes when every gating evaluator passes it.">
          <CheckList items={fields.gatingEvaluators} mono />
        </Section>
      </div>
      <div className="setup-col">
        <Section title="What may change" hint="Each experiment changes exactly one of these, as an override on the same agent version.">
          <CheckList items={fields.changes} />
        </Section>
        <SavedLoopSettings fields={fields} />
      </div>
    </fieldset>
  );
}

export function NewLoopSetupCard({ edit }: { edit: SetupEdit }) {
  const { values, onChange } = edit;
  const toggle = <T extends string>(list: T[], id: T, on: boolean) => on ? [...list, id] : list.filter((x) => x !== id);
  return (
    <fieldset className="setup-card new-loop-card" disabled={edit.locked} aria-label="Loop setup">
      <Section title="What to test">
        <Field label="Loop name">
          <Input className="setup-input" value={values.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="e.g. Shorter tutor answers" invalid={edit.nameTaken} />
        </Field>
        <div className="setup-field">
          <label className="setup-label" htmlFor="loop-cohort">Cohort</label>
          <select id="loop-cohort" className="ev-select native-select setup-input" value={values.cohortVersionId} onChange={(e) => onChange({ cohortVersionId: e.target.value })}>
            {!edit.cohortVersions.length && <option value="">No cohorts yet</option>}
            {edit.cohortVersions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
        <details className="setup-advanced">
          <summary>Hypothesis (optional)</summary>
          <Field label="What do you expect to improve?">
            <textarea className="ev-input textarea setup-input" rows={2} value={values.hypothesis} onChange={(e) => onChange({ hypothesis: e.target.value })} />
          </Field>
        </details>
        <div role="group" aria-label="Which evaluators decide if a session passes?">
          <p className="setup-label">Which evaluators decide if a session passes?</p>
          <OptionList options={edit.evaluators} selected={values.evaluators} onToggle={(id, on) => onChange({ evaluators: toggle(values.evaluators, id, on) })} />
          {edit.evaluatorsFooter}
        </div>
      </Section>
      <Section title="What can change?" hint="Each experiment changes one of the options you select.">
        <OptionList options={edit.changes} selected={values.changes} onToggle={(id, on) => onChange({ changes: toggle(values.changes, id, on) })} />
        {edit.changesFooter}
      </Section>
      <NewLoopSettings edit={edit} />
    </fieldset>
  );
}

function SavedLoopSettings({ fields }: { fields: SetupFields }) {
  return (
    <>
      <Section title="Success" hint={fields.rules ? "An Experiment that reaches the target gets a fresh set of Runs for confirmation." : "A run is green when its pass rate is 100%. The loop passes when one experiment has this number of green runs in a row."}>
        <div className="setup-grid">
          {fields.rules ? (
            <>
              <UnitField label="Runs per Experiment" unit="Runs" value={fields.rules.n} />
              <UnitField label="k" unit="Runs" value={fields.rules.k} />
              <UnitField label="Target" unit="" value={fields.rules.target} />
            </>
          ) : <UnitField label="Consecutive green runs" unit="runs" value={fields.greenRuns} />}
        </div>
      </Section>
      <Section title="Stopping" hint={fields.rules ? "The Experiment limit excludes the Control Experiment. The budget is for the full Loop." : "The cap counts runs, and it includes the runs of the control experiment and retries. The budget is for the full loop."}>
        <div className="setup-grid">
          <UnitField label={fields.rules ? "Maximum Experiments" : "Maximum total runs"} unit={fields.rules ? "Experiments" : "runs"} value={fields.rules?.maxExperiments ?? fields.maxRuns} />
          <UnitField label="Loop budget" unit="USD" value={fields.budget} />
        </div>
      </Section>
    </>
  );
}

const RIGOR_OPTIONS: { id: Rigor; label: string; description: string; badge?: string }[] = [
  { id: "low", label: RIGOR_LABELS.low, description: "Fewer Runs, faster results" },
  { id: "medium", label: RIGOR_LABELS.medium, description: "Balance cost and reliability", badge: "Recommended" },
  { id: "high", label: RIGOR_LABELS.high, description: "More evidence before accepting a change" },
];

function NewLoopSettings({ edit: { values, rules, locked, onChange } }: { edit: SetupEdit }) {
  const compatibilityId = useId();
  const targetChoiceId = useId();
  const draftPrId = useId();
  const draftPr = draftPrAvailability(values.changes, locked);
  const { errors } = rules;
  const [resetMessage, setResetMessage] = useState("");
  const exampleTarget = rules.effectiveImprovement === null ? null : exampleTargetPercent(rules.effectiveImprovement);
  function selectRigor(rigor: Rigor) {
    if (locked || rigor === values.rigor) return;
    const cleared = [
      values.n.trim() && "Runs per Experiment",
      values.k.trim() && "Reliability attempts",
      (values.improvement.trim() || values.target.trim()) && "Target",
    ].filter(Boolean);
    setResetMessage(cleared.length ? `Cleared overrides for ${cleared.join(", ")}. Using ${RIGOR_LABELS[rigor]} defaults.` : "");
    onChange({ rigor, n: "", k: "", improvement: "", target: "" });
  }
  function changeOverride(change: Partial<SetupValues>) {
    setResetMessage("");
    onChange(change);
  }
  const compatibility = errors.compatibility ? compatibilityId : undefined;
  const targetChoice = errors.targetChoice ? targetChoiceId : undefined;
  const fromRigor = (value: number | null) => value === null ? "From Rigor" : `${value} (from Rigor)`;
  return (
    <>
      <Section title="When an Experiment passes" hint="A changed Experiment that reaches the Target gets Confirmation: a fresh set of Runs. It passes when the mean pass^k of those Runs also reaches the Target. Rigor sets how many Runs each set has.">
        <RadioCardGroup legend="Rigor" name="loop-rigor" options={RIGOR_OPTIONS} value={values.rigor} disabled={locked} onValueChange={selectRigor} />
        <p className="setup-hint" aria-live="polite">
          {rulesSummary(rules)}
          {exampleTarget !== null && <><br />Target example: {exampleTarget}% if Control scores {EXAMPLE_CONTROL_PERCENT}%</>}
        </p>
        <div role="status">{resetMessage && <p className="setup-hint">{resetMessage}</p>}</div>
      </Section>
      <Section title="When to stop" hint="The Experiment limit excludes the Control Experiment. The budget is for the full Loop.">
        <div className="setup-grid">
          <RuleInput label="Experiment limit" value={values.maxExperiments} onChange={(maxExperiments) => onChange({ maxExperiments })} error={errors.maxExperiments} />
          <NumberField label="Loop budget" unit="USD" value={values.budget} min={0} step={0.01} onChange={(budget) => onChange({ budget })} />
        </div>
        <p className="setup-hint" aria-live="polite">
          {rules.maxCompleteRuns === null ? null : <>Up to <strong>{rules.maxCompleteRuns.toLocaleString("en-US")} complete Runs</strong>, including Control and any confirmation Runs.</>}
        </p>
        <div className="setup-check">
          <Checkbox
            id={draftPrId}
            checked={values.draftPr}
            disabled={draftPr.disabled}
            aria-describedby={`${draftPrId}-${draftPr.needsSystemPrompt ? "reason" : "help"}`}
            onCheckedChange={(draftPr) => onChange({ draftPr })}
          />
          <div>
            <label className="setup-check-label" htmlFor={draftPrId}>Create a draft PR</label>{" "}
            <span className="setup-check-help setup-problem" id={`${draftPrId}-reason`} aria-live="polite">
              {draftPr.needsSystemPrompt ? "Allow system prompt changes to create a draft PR." : null}
            </span>
            <div className="setup-check-help" id={`${draftPrId}-help`}>
              If the Loop passes with a prompt change, your coding agent opens a draft PR for review.
            </div>
          </div>
        </div>
      </Section>
      <div className="setup-section">
        <details className="setup-advanced">
          <summary>Advanced settings</summary>
          <div className="setup-section">
            <p className="setup-hint">Leave a field blank to use its default.</p>
            <div className="setup-grid">
              <RuleInput label="Runs per Experiment" value={values.n} placeholder={fromRigor(rules.rigorN)} onChange={(n) => changeOverride({ n })} error={errors.n} relatedErrorId={compatibility} />
              <RuleInput label="Reliability attempts" value={values.k} placeholder={fromRigor(rules.rigorK)} onChange={(k) => changeOverride({ k })} error={errors.k} relatedErrorId={compatibility} />
            </div>
            <div className="setup-grid">
              <RuleInput label="Improvement over Control (% of the shortfall)" value={values.improvement} placeholder={String(Number(RIGOR_TARGET_SHARE[values.rigor]) * 100)} decimal onChange={(improvement) => changeOverride({ improvement })} error={errors.improvement} relatedErrorId={targetChoice} />
              <RuleInput label="Absolute target (%)" value={values.target} decimal onChange={(target) => changeOverride({ target })} error={errors.target} relatedErrorId={targetChoice} help="Sets a fixed Target percentage." />
            </div>
          </div>
        </details>
        <div aria-live="polite" id={compatibilityId} className="setup-hint setup-problem">{errors.compatibility}</div>
        <div aria-live="polite" id={targetChoiceId} className="setup-hint setup-problem">{errors.targetChoice}</div>
      </div>

    </>
  );
}

function RuleInput({ label, value, onChange, placeholder, error, relatedErrorId, decimal, help }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error: string | null;
  relatedErrorId?: string;
  decimal?: boolean;
  help?: string;
}) {
  const id = useId();
  const description = [help && `${id}-help`, error && `${id}-error`, relatedErrorId].filter(Boolean).join(" ");
  return (
    <div className="setup-field">
      <label className="setup-label" htmlFor={id}>{label}</label>
      <Input id={id} className="setup-input" inputMode={decimal ? "decimal" : "numeric"} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} invalid={!!(error || relatedErrorId)} aria-describedby={description || undefined} />
      {help ? <span className="setup-hint" id={`${id}-help`}>{help}</span> : null}
      {error ? <span className="setup-hint setup-problem" id={`${id}-error`}>{error}</span> : null}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="setup-section">
      <div className="setup-section-head">
        <h3 className="setup-section-title">{title}</h3>
        {hint ? <p className="setup-hint">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="setup-field">
      <span className="setup-label">{label}</span>
      {children}
    </label>
  );
}

// The items that the loop names. An absent list is one dash, with no checkbox.
function CheckList({ items, mono }: { items: string[]; mono?: boolean }) {
  return (
    <ul className="setup-checks">
      {items.map((item) => (
        <li key={item} className="setup-check">
          {item === ABSENT ? null : <Checkbox checked disabled onCheckedChange={() => {}} aria-label={item} />}
          <span className={mono ? "setup-check-label mono" : "setup-check-label"}>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function UnitField({ label, unit, value }: { label: string; unit: string; value: string }) {
  return (
    <Field label={label}>
      <span className="setup-unit-input">
        <Input className="setup-input mono" readOnly value={value} />
        <span className="setup-unit">{unit}</span>
      </span>
    </Field>
  );
}

// The items that a person can select. The label is a real label of its checkbox, so a disabled fieldset stops a click on the text too.
function OptionList<Id extends string>({ options, selected, onToggle, mono }: { options: SetupOption<Id>[]; selected: Id[]; onToggle: (id: Id, on: boolean) => void; mono?: boolean }) {
  const base = useId();
  return (
    <ul className="setup-checks">
      {options.map((option) => (
        <li key={option.id} className="setup-check">
          <Checkbox id={`${base}-${option.id}`} checked={selected.includes(option.id)} onCheckedChange={(on) => onToggle(option.id, on)} />
          <label className="setup-check-text" htmlFor={`${base}-${option.id}`}>
            <span className={mono ? "setup-check-label mono" : "setup-check-label"}>{option.label}</span>
            {option.help ? <span className="setup-check-help">{option.help}</span> : null}
          </label>
        </li>
      ))}
    </ul>
  );
}

// A number that stays in its limits. An empty field gives the minimum.
function NumberField({ label, unit, value, min, step, onChange }: { label: string; unit: string; value: number; min: number; step?: number; onChange: (n: number) => void }) {
  return (
    <Field label={label}>
      <span className="setup-unit-input">
        <input className="ev-input setup-input mono" type="number" min={min} step={step ?? 1} value={value} onChange={(e) => onChange(Math.max(min, Number(e.target.value) || min))} />
        <span className="setup-unit">{unit}</span>
      </span>
    </Field>
  );
}

import { useId, type ReactNode } from "react";
import { Checkbox, Input } from "../../../design-system/components";
import { ABSENT, DEFAULT_RELIABILITY_ATTEMPTS, DEFAULT_TARGET, type NewLoopRules, type SetupFields, type SetupValues } from "../../../lib/loopSetup";
import { meanText } from "../../../lib/format";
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
};

// The setup card of a loop: two columns of sections, each with its title and
// hint above its fields.
// - `fields`: the read-only card of the loop page. The fieldset is disabled,
//   so no field takes an edit. The card shows at full opacity.
// - `edit`: the editable card of the New loop page. After Approve it is locked:
//   the fieldset is disabled, and the card shows at 50% opacity.
export function SetupCard(props: { fields: SetupFields } | { edit: SetupEdit }) {
  const edit = "edit" in props ? props.edit : null;
  const fields = "fields" in props ? props.fields : null;
  const set = edit?.onChange;
  const toggle = <T extends string>(list: T[], id: T, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  return (
    <fieldset className={edit?.locked ? "setup-card locked" : "setup-card"} disabled={!edit || edit.locked} aria-label="Loop setup">
      <div className="setup-col">
        <Section title="Basics" hint="A hypothesis names the failure and its suspected cause. It is stored on every experiment. The cohort version stays the same for the full loop.">
          <Field label="Name">
            {edit ? (
              <Input className="setup-input" value={edit.values.name} onChange={(e) => set?.({ name: e.target.value })} placeholder="Day-30 refunds" invalid={edit.nameTaken} />
            ) : (
              <Input className="setup-input" readOnly value={fields?.name} />
            )}
          </Field>
          {edit ? (
            <Field label="Hypothesis (optional)">
              <textarea className="ev-input textarea setup-input" rows={3} value={edit.values.hypothesis} onChange={(e) => set?.({ hypothesis: e.target.value })} placeholder="The agent reads the 30-day window as exclusive and declines damaged items delivered exactly 30 days ago. Making the boundary explicit should fix them." />
            </Field>
          ) : (
            // Text that wraps, not a textarea: a disabled textarea cannot scroll with the keyboard, so the card shows the full hypothesis.
            <div className="setup-field">
              <span className="setup-label">Hypothesis</span>
              <p className="ev-input setup-input setup-text">{fields?.hypothesis}</p>
            </div>
          )}
          <Field label="Cohort version">
            {edit ? (
              <select className="ev-select native-select setup-input" value={edit.values.cohortVersionId} onChange={(e) => set?.({ cohortVersionId: e.target.value })}>
                {edit.cohortVersions.length === 0 ? <option value="">No cohorts yet</option> : null}
                {edit.cohortVersions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input className="setup-input" readOnly value={fields?.cohort} />
            )}
          </Field>
        </Section>
        <Section title="Gating evaluators" hint="Evaluators that return pass or fail. A case passes when every gating evaluator passes it.">
          {edit ? (
            <>
              <OptionList options={edit.evaluators} selected={edit.values.evaluators} onToggle={(id, on) => set?.({ evaluators: toggle(edit.values.evaluators, id, on) })} mono />
              {edit.evaluatorsFooter}
            </>
          ) : (
            <CheckList items={fields?.gatingEvaluators ?? []} mono />
          )}
        </Section>
      </div>
      <div className="setup-col">
        <Section title="What may change" hint="Each experiment changes exactly one of these, as an override on the same agent version.">
          {edit ? (
            <OptionList options={edit.changes} selected={edit.values.changes} onToggle={(id, on) => set?.({ changes: toggle(edit.values.changes, id, on) })} />
          ) : (
            <CheckList items={fields?.changes ?? []} />
          )}
        </Section>
        {edit ? <NewLoopSettings edit={edit} /> : fields ? <SavedLoopSettings fields={fields} /> : null}
      </div>
    </fieldset>
  );
}

function SavedLoopSettings({ fields }: { fields: SetupFields }) {
  return (
    <>
      <Section title="Success" hint={fields.rules ? "The target is a mean pass^k. An Experiment that reaches it gets a new set of Runs for confirmation." : "A run is green when its pass rate is 100%. The loop passes when one experiment has this number of green runs in a row."}>
        <div className="setup-grid">
          {fields.rules ? (
            <>
              <UnitField label="Runs per Experiment" unit="Runs" value={fields.rules.n} />
              <UnitField label="k" unit="Runs" value={fields.rules.k} />
              <UnitField label="Target score" unit="" value={fields.rules.target} />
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

function NewLoopSettings({ edit: { values, rules, onChange } }: { edit: SetupEdit }) {
  const compatibilityId = useId();
  const { errors } = rules;
  const compatibility = errors.compatibility ? compatibilityId : undefined;
  const attempts = rules.k === 1 ? "attempt" : "attempts";
  return (
    <>
      <Section title="Evaluation">
        <dl className="setup-grid setup-rule-summary">
          <div>
            <dt className="setup-label">Runs per Experiment</dt>
            <dd className="setup-rule-value">
              {rules.n ?? ABSENT}
              {!rules.nOverride && rules.n !== null ? <span className="setup-hint"> (Automatic)</span> : null}
            </dd>
            <dd className="setup-hint">Each Run replays every session in the cohort once.</dd>
          </div>
          <div>
            <dt className="setup-label">Reliability</dt>
            <dd className="setup-rule-value">{rules.k !== null ? `Across ${rules.k} ${attempts}` : ABSENT}</dd>
            <dd className="setup-hint">How often all of those attempts at the same session would pass, averaged across the cohort.</dd>
          </div>
        </dl>
        <details className="setup-advanced">
          <summary>Advanced settings</summary>
          <div className="setup-section">
            <p className="setup-hint">Leave a field blank to use its default.</p>
            <div className="setup-grid">
              <RuleInput label="Runs per Experiment" value={values.n} placeholder={rules.defaultN === null ? "Automatic" : `${rules.defaultN} (Automatic)`} onChange={(n) => onChange({ n })} error={errors.n} relatedErrorId={compatibility} />
              <RuleInput label="Reliability attempts" value={values.k} placeholder={`${DEFAULT_RELIABILITY_ATTEMPTS} (Default)`} onChange={(k) => onChange({ k })} error={errors.k} relatedErrorId={compatibility} />
            </div>
            <RuleInput label="Target score" value={values.target} placeholder={`${meanText(DEFAULT_TARGET)} (Default)`} decimal onChange={(target) => onChange({ target })} error={errors.target} help="A decimal between 0 and 1, rounded up to two decimals. Set this before Control if you know what is good enough. An improvement must reach the target again on fresh Runs." />
          </div>
        </details>
        <div aria-live="polite" id={compatibilityId} className="setup-hint setup-problem">{errors.compatibility}</div>
      </Section>
      <Section title="Stopping" hint="The Experiment limit excludes the Control Experiment. The budget is for the full Loop.">
        <div className="setup-grid">
          <RuleInput label="Experiment limit" value={values.maxExperiments} onChange={(maxExperiments) => onChange({ maxExperiments })} error={errors.maxExperiments} />
          <NumberField label="Loop budget" unit="USD" value={values.budget} min={0} step={0.01} onChange={(budget) => onChange({ budget })} />
        </div>
        <p className="setup-hint" aria-live="polite">
          {rules.maxCompleteRuns === null ? null : <>Up to <strong>{rules.maxCompleteRuns.toLocaleString("en-US")} complete Runs</strong>, including Control and any confirmation Runs.</>}
        </p>
      </Section>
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

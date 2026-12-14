// "2/4" with a thin bar: the passed cases over the cases with a verdict, as
// on a result card. "0/0" with no verdict. `baselinePoints` is the change from
// the recorded sessions, for a run that scored them (dormant: a Loop never
// scores them).
export function PassRate({ passed, scored, baselinePoints = null, compact }: { passed: number; scored: number; baselinePoints?: number | null; compact?: boolean }) {
  const pct = scored ? Math.round((passed / scored) * 100) : 0;
  return (
    <span className={compact ? "pass-rate compact" : "pass-rate"}>
      <span className="pass-rate-bar" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="pass-rate-count mono">
        {passed}/{scored}
      </span>
      {baselinePoints != null ? <Delta points={baselinePoints} /> : null}
    </span>
  );
}

// `versus` names what the change is from when it is not the baseline, such
// as "vs control", and `title` then says it in full.
export function Delta({ points, versus, title = "Change in pass rate from the baseline sessions" }: { points: number; versus?: string; title?: string }) {
  const cls = points > 0 ? "delta up" : points < 0 ? "delta down" : "delta flat";
  const text = points > 0 ? `+${points} pts` : points < 0 ? `${points} pts` : "±0";
  return (
    <span className={cls} title={title}>
      {versus ? `${text} ${versus}` : text}
    </span>
  );
}

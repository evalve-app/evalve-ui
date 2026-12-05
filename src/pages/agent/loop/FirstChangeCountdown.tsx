import { useEffect } from "react";
import { Alert, Button } from "../../../design-system/components";
import { formatDateTime } from "../../../lib/format";
import { deadlinePassed, timeLeft } from "../../../lib/loopTarget";
import { useNow } from "../../../lib/useNow";
import type { LoopStatusCheck } from "./useLoopStatusCheck";

export function FirstChangeCountdown({ deadline, statusCheck, cancelBusy }: { deadline: string; statusCheck: LoopStatusCheck; cancelBusy: boolean }) {
  const now = useNow(1000);
  const { busy, phase, checkedDeadline, checkStatus } = statusCheck;
  const needsDeadlineCheck = deadlinePassed(deadline, now) && checkedDeadline !== deadline;
  useEffect(() => {
    if (!needsDeadlineCheck || busy || cancelBusy) return;
    const check = window.setTimeout(() => void checkStatus(deadline), 0);
    return () => window.clearTimeout(check);
  }, [needsDeadlineCheck, deadline, busy, cancelBusy, checkStatus]);

  return (
    <div className="loop-first-change">
      <p className="field-hint">Time left to submit the first change <strong className="mono">{timeLeft(deadline, now)}</strong></p>
      <p className="field-hint">Deadline {formatDateTime(deadline)}</p>
      {phase === "checking" || needsDeadlineCheck ? <p role="status">Checking Loop status…</p> : null}
      {phase === "unknown" ? (
        <Alert variant="warning" title="We couldn't confirm the Loop's current status">
          <p>The page shows the last known state.</p>
          <Button variant="outline" onClick={() => void checkStatus(deadline)} disabled={busy || cancelBusy}>Retry status check</Button>
        </Alert>
      ) : null}
    </div>
  );
}

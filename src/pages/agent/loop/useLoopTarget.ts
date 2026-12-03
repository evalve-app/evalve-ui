import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getLoop, setLoopTarget, type LoopDetail } from "../../../api/evalve";
import { parseTarget, saveTargetAndReconcile, targetRejection, targetRequest } from "../../../lib/loopTarget";
import { LOOP_LISTS_KEY, loopQuery } from "../../../lib/queries";

export function useLoopTarget(loopId: string) {
  const client = useQueryClient();
  const [phase, setPhase] = useState<"ready" | "saving" | "checking" | "unknown">("ready");
  const [problem, setProblem] = useState<string | null>(null);
  const [uncertainty, setUncertainty] = useState<"save" | "expiry">("save");
  const [checkedDeadline, setCheckedDeadline] = useState<string | null>(null);
  // This ref also guards two submits in the same render, before React disables the button.
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);

  const publish = useCallback(async (loop: LoopDetail, signal: AbortSignal) => {
    const { queryKey } = loopQuery(loopId);
    await client.cancelQueries({ queryKey });
    if (signal.aborted) return;
    client.setQueryData(queryKey, loop);
    void client.invalidateQueries({ queryKey: LOOP_LISTS_KEY });
  }, [client, loopId]);

  const submit = useCallback(async (value: string, controlMean: string) => {
    if (operation.current) return;
    const parsed = parseTarget(value);
    if (parsed.error !== null) { setProblem(parsed.error); return; }
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPhase("saving");
    setProblem(null);
    setUncertainty("save");
    try {
      await client.cancelQueries({ queryKey: loopQuery(loopId).queryKey });
      const result = await saveTargetAndReconcile(
        () => targetRequest((requestSignal) => setLoopTarget(loopId, parsed.target, requestSignal), signal),
        () => {
          if (!signal.aborted) setPhase("checking");
          return targetRequest((requestSignal) => getLoop(loopId, requestSignal), signal);
        },
      );
      if (signal.aborted) return;
      if (result.kind === "confirmed") {
        await publish(result.loop, signal);
        if (!signal.aborted) setPhase("ready");
      } else if (result.kind === "rejected") {
        setProblem(targetRejection(result.error, parsed.target, controlMean));
        setPhase("ready");
      } else setPhase("unknown");
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }, [client, loopId, publish]);

  const checkStatus = useCallback(async (deadline: string | null) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPhase("checking");
    setProblem(null);
    setUncertainty(deadline ? "expiry" : "save");
    if (deadline) setCheckedDeadline(deadline);
    try {
      await client.cancelQueries({ queryKey: loopQuery(loopId).queryKey });
      const loop = await targetRequest((requestSignal) => getLoop(loopId, requestSignal), signal);
      await publish(loop, signal);
      // The latest backend state decides whether the Loop is still waiting.
      if (!signal.aborted) setPhase("ready");
    } catch {
      if (!signal.aborted) setPhase("unknown");
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }, [client, loopId, publish]);

  return { phase, busy: phase === "saving" || phase === "checking", problem, uncertainty, checkedDeadline, submit, checkStatus };
}

export type LoopTargetControl = ReturnType<typeof useLoopTarget>;

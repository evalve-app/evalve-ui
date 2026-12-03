import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getLoop } from "../../../api/evalve";
import { boundedRequest } from "../../../lib/loopTarget";
import { LOOP_LISTS_KEY, loopQuery } from "../../../lib/queries";

// Asks the backend for the Loop's state when the first-change countdown reaches
// zero. The browser's clock never declares the wait expired by itself: the page
// shows what this read returns, or a retry when the read fails.
export function useLoopStatusCheck(loopId: string) {
  const client = useQueryClient();
  const [phase, setPhase] = useState<"ready" | "checking" | "unknown">("ready");
  const [checkedDeadline, setCheckedDeadline] = useState<string | null>(null);
  // This ref also guards two checks in the same render.
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);

  const checkStatus = useCallback(async (deadline: string | null) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPhase("checking");
    setCheckedDeadline(deadline);
    try {
      const { queryKey } = loopQuery(loopId);
      await client.cancelQueries({ queryKey });
      const loop = await boundedRequest((requestSignal) => getLoop(loopId, requestSignal), signal);
      await client.cancelQueries({ queryKey });
      if (signal.aborted) return;
      client.setQueryData(queryKey, loop);
      void client.invalidateQueries({ queryKey: LOOP_LISTS_KEY });
      // The latest backend state decides whether the Loop is still waiting.
      setPhase("ready");
    } catch {
      if (!signal.aborted) setPhase("unknown");
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }, [client, loopId]);

  return { phase, busy: phase === "checking", checkedDeadline, checkStatus };
}

export type LoopStatusCheck = ReturnType<typeof useLoopStatusCheck>;

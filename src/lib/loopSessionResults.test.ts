import { describe, expect, it } from "vitest";
import type { LoopDetail } from "../api/evalve";
import { backendLoopOf, loopRunOf } from "./loopSessionResults";

const LOOP_ID = "6566fe7d-2b56-4e14-9cee-07e69c7eeae7";

describe("backendLoopOf", () => {
  it("gives the Loop and the experiment number of an experiment that belongs to a Loop of the Evalve backend", () => {
    expect(backendLoopOf(`evalve-${LOOP_ID}-exp-0`)).toEqual({ loopId: LOOP_ID, experiment: 0 });
    expect(backendLoopOf(`evalve-${LOOP_ID}-exp-12`)).toEqual({ loopId: LOOP_ID, experiment: 12 });
  });

  it("is null for an experiment that does not belong to a Loop", () => {
    expect(backendLoopOf("studybot-scope-test")).toBeNull();
    expect(backendLoopOf(`evalve-${LOOP_ID}`)).toBeNull();
  });

  // A Skill Loop has no Loop in the Evalve backend, so no session results to load.
  it("is null for an experiment of a Skill Loop", () => {
    expect(backendLoopOf("day-30-refunds-round-2")).toBeNull();
  });
});

describe("loopRunOf", () => {
  const run = (number: number, runId: string | null) => ({ number, run_id: runId, result: null }) as LoopDetail["experiments"][number]["runs"][number];
  const loop = {
    loop_id: LOOP_ID,
    experiments: [
      { number: 0, runs: [run(1, "kitaru-a"), run(2, "kitaru-b")] },
      { number: 1, runs: [run(1, "kitaru-c"), run(2, null)] },
    ],
  } as unknown as LoopDetail;

  it("finds the Loop run with the Kitaru run id, in the experiment of that number", () => {
    expect(loopRunOf(loop, 0, "kitaru-b")).toBe(loop.experiments[0].runs[1]);
    expect(loopRunOf(loop, 1, "kitaru-c")).toBe(loop.experiments[1].runs[0]);
  });

  it("is null when the experiment has no run with that id", () => {
    expect(loopRunOf(loop, 0, "kitaru-c")).toBeNull();
    expect(loopRunOf(loop, 0, "kitaru-z")).toBeNull();
  });

  it("is null when the Loop has no experiment of that number", () => {
    expect(loopRunOf(loop, 5, "kitaru-a")).toBeNull();
  });
});

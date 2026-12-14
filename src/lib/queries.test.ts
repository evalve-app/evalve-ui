import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import { loopQuery } from "./queries";

describe("loopQuery", () => {
  const { retry } = loopQuery("loop-1");

  it("retries a failed read of a Loop up to three times", () => {
    const error = new ApiError(502, null);
    expect([0, 1, 2, 3].map((count) => retry(count, error))).toEqual([true, true, true, false]);
    expect(retry(0, new Error("network"))).toBe(true);
  });

  it("does not retry a Loop that the backend does not have", () => {
    expect(retry(0, new ApiError(404, null))).toBe(false);
  });
});

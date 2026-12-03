import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError, UnauthorizedError } from "./client";
let targetApi: typeof import("./evalve");

const NativeRequest = globalThis.Request;
// Browsers resolve relative URLs against their origin. Node needs a base for
// this API boundary test; every request is intercepted and leaves no process.
function mockTransport(status: number, body: unknown) {
  vi.stubGlobal("Request", class extends NativeRequest {
    constructor(input: string | URL | Request, init?: RequestInit) {
      super(typeof input === "string" ? new URL(input, "http://fixture.local") : input, init);
    }
  });
  vi.stubGlobal("localStorage", { getItem: () => "fixture-csrf" });
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeAll(async () => {
  mockTransport(200, {});
  targetApi = await import("./evalve");
});

afterEach(() => vi.unstubAllGlobals());

describe("the dashboard target API", () => {
  it("posts the exact target with the existing session and CSRF protection", async () => {
    const transport = mockTransport(200, { loop_id: "loop-622" });
    await targetApi.setLoopTarget("loop-622", "0.8055");
    expect(transport).toHaveBeenCalledTimes(1);
    const request = transport.mock.calls[0][0] as Request;
    expect(request.url).toBe("http://fixture.local/evalve/v1/loops/loop-622/target");
    expect(request.method).toBe("POST");
    expect(request.credentials).toBe("same-origin");
    expect(request.headers.get("X-CSRF-Token")).toBe("fixture-csrf");
    expect(request.headers.has("Authorization")).toBe(false);
    expect(await request.json()).toEqual({ target: "0.8055" });
  });

  it.each([409, 422, 503])("preserves the backend's HTTP %s detail for reconciliation or rejection", async (status) => {
    const transport = mockTransport(status, { detail: "The target was not accepted." });
    await expect(targetApi.setLoopTarget("loop-622", "0.6")).rejects.toEqual(new ApiError(status, "The target was not accepted."));
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("uses the normal sign-in failure instead of retrying a POST", async () => {
    const transport = mockTransport(401, { detail: "Not signed in." });
    await expect(targetApi.setLoopTarget("loop-622", "0.8")).rejects.toBeInstanceOf(UnauthorizedError);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("passes query cancellation through to the status request", async () => {
    const transport = mockTransport(200, { loop_id: "loop-622" });
    const controller = new AbortController();
    await targetApi.getLoop("loop-622", controller.signal);
    const request = transport.mock.calls[0][0] as Request;
    expect(request.signal.aborted).toBe(false);
    controller.abort();
    expect(request.signal.aborted).toBe(true);
  });
});

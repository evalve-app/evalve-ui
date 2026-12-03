import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
let loopApi: typeof import("./evalve");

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
  loopApi = await import("./evalve");
});

afterEach(() => vi.unstubAllGlobals());

describe("the dashboard Loop API", () => {
  it("passes query cancellation through to the status request", async () => {
    const transport = mockTransport(200, { loop_id: "loop-622" });
    const controller = new AbortController();
    await loopApi.getLoop("loop-622", controller.signal);
    const request = transport.mock.calls[0][0] as Request;
    expect(request.signal.aborted).toBe(false);
    controller.abort();
    expect(request.signal.aborted).toBe(true);
  });
});

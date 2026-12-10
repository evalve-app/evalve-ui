import { expect, it } from "vitest";
import { ApiError } from "../api/client";
import type { ModelCatalog } from "../api/evalve";
import { modelCatalogState, sameModelIds } from "./modelCatalog";

const checkedAt = "2026-12-08T22:00:00Z";
const ids = ["provider/model:exact", "gpt-4.1"];
const data: ModelCatalog = {
  agent_version_id: "version-a",
  status: "ready",
  checked_at: checkedAt,
  models: ids.map((id) => ({ id })),
  message: null,
};
const ready = { kind: "ready", ids, checkedAt } as const;
const read = (change: Partial<ModelCatalog> = {}, error: unknown = null, isFetching = false) =>
  modelCatalogState("version-a", { data: { ...data, ...change }, error, isFetching });

it("keeps the exact IDs in catalog order and the discovery check time during a refresh", () => {
  expect(read()).toEqual(ready);
  expect(read({}, null, true)).toEqual(ready);
});

it.each([
  ["missing", "Model discovery has not completed for this agent version."],
  ["stale", "Model discovery is out of date for this agent version."],
  ["unavailable", "Model discovery is unavailable for this agent version."],
  ["empty", "Discovery found no compatible models for this agent version."],
] as const)("blocks a %s catalog and gives its reason", (status, message) => {
  expect(read({ status })).toEqual({ kind: "blocked", checkedAt, message });
});

it("uses the backend reason when available and blocks a ready response without any IDs", () => {
  expect(read({ status: "stale", message: "An attached replay secret changed after model discovery." })).toEqual({
    kind: "blocked", checkedAt, message: "An attached replay secret changed after model discovery.",
  });
  const empty = {
    kind: "blocked", checkedAt, message: "Discovery found no compatible models for this agent version.",
  };
  expect(read({ models: [] })).toEqual(empty);
  expect(read({ models: undefined })).toEqual(empty);
});

it("blocks cached IDs after a failed read and for a different version", () => {
  expect(read({ agent_version_id: "version-b" }, null, true)).toEqual({ kind: "loading", checkedAt: null });
  expect(read({}, new Error("Network error"), true)).toEqual({ kind: "loading", checkedAt: null });
  expect(read({}, new ApiError(403, "Kitaru denied access to this agent version."))).toEqual({
    kind: "blocked", checkedAt: null, message: "Kitaru denied access to this agent version.",
  });
  const unavailable = { kind: "blocked", checkedAt: null, message: "Could not load compatible models for this agent version." };
  expect(read({}, new Error("Network error"))).toEqual(unavailable);
  expect(read({ agent_version_id: "version-b" })).toEqual(unavailable);
});

it("requires the same IDs in the same order and allows a newer timestamp", () => {
  expect(sameModelIds(ready, { ...ready, checkedAt: "2026-12-08T23:00:00Z" })).toBe(true);
  expect(sameModelIds(ready, { ...ready, ids: [...ids].reverse() })).toBe(false);
  expect(sameModelIds(ready, { ...ready, ids: [...ids, "new-id"] })).toBe(false);
});

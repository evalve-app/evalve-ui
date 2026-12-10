import { ApiError } from "../api/client";
import type { ModelCatalog } from "../api/evalve";

export type ReadyModelCatalog = { kind: "ready"; ids: string[]; checkedAt: string | null };
export type ModelCatalogState = ReadyModelCatalog
  | { kind: "loading"; checkedAt: null }
  | { kind: "blocked"; message: string; checkedAt: string | null };

const BLOCKED_MESSAGES: Record<Exclude<ModelCatalog["status"], "ready">, string> = {
  missing: "Model discovery has not completed for this agent version.",
  stale: "Model discovery is out of date for this agent version.",
  unavailable: "Model discovery is unavailable for this agent version.",
  empty: "Discovery found no compatible models for this agent version.",
};

export function modelCatalogState(versionId: string, { data, error, isFetching }: {
  data: ModelCatalog | undefined;
  error: unknown;
  isFetching: boolean;
}): ModelCatalogState {
  // Keep a successful answer for this version visible during a refresh. A failed read can leave old data in the query.
  if (error || data?.agent_version_id !== versionId) {
    if (isFetching) return { kind: "loading", checkedAt: null };
    const message = error instanceof ApiError && error.detail && error.detail !== "Not Found"
      ? error.detail
      : "Could not load compatible models for this agent version.";
    return { kind: "blocked", message, checkedAt: null };
  }
  const checkedAt = data.checked_at ?? null;
  if (data.status !== "ready") {
    return { kind: "blocked", message: data.message || BLOCKED_MESSAGES[data.status], checkedAt };
  }
  if (!data.models?.length) return { kind: "blocked", message: BLOCKED_MESSAGES.empty, checkedAt };
  return { kind: "ready", ids: data.models.map((model) => model.id), checkedAt };
}

export function sameModelIds(reviewed: ReadyModelCatalog, current: ReadyModelCatalog): boolean {
  return reviewed.ids.length === current.ids.length && reviewed.ids.every((id, index) => id === current.ids[index]);
}

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ModelCatalog } from "../../../api/evalve";
import { NewLoopPage } from "./NewLoopPage";

vi.mock("../../../api/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../api/client")>(),
  getCurrentAccount: async () => ({ id: "account" }),
  listAgentVersions: async () => backend.versions,
  listExperiments: async () => [],
  listEvaluators: async () => [{ name: "accuracy", latest_version: 1 }],
}));

// The answer of the health call. `null` is a backend that does not answer.
const backend = vi.hoisted(() => ({
  version: "0.7.0" as string | null,
  versions: [{ id: "agent-v1", version: 1 }],
  catalog: vi.fn<(id: string) => Promise<ModelCatalog>>(),
}));

vi.mock("../../../api/evalve", () => ({
  getBackendVersion: async () => {
    if (backend.version === null) throw new Error("Could not reach the Evalve backend.");
    return backend.version;
  },
  getModelCatalog: (id: string) => backend.catalog(id),
  listAllLoops: async () => [],
}));

vi.mock("../../../lib/useCohorts", () => ({
  useCohorts: () => ({
    cohorts: { data: [{ id: "cohort", name: "Tutor sessions" }] },
    versionsByCohort: { cohort: [{ id: "cohort-v1", version: 1, session_count: 7 }] },
  }),
}));

const firstCheck = "2026-12-08T22:00:00Z";
function readyCatalog(id: string, ids: string[], checkedAt = firstCheck): ModelCatalog {
  return { agent_version_id: id, status: "ready", checked_at: checkedAt, models: ids.map((id) => ({ id })), message: null };
}

afterEach(cleanup);
beforeEach(() => {
  backend.version = "0.7.0";
  backend.versions = [{ id: "agent-v1", version: 1 }];
  backend.catalog.mockReset().mockImplementation(async (id) => readyCatalog(id, ["gpt-4.1"]));
});

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

// Opens New Loop and fills the two fields that have no default.
async function fillSetup(queryClient = createQueryClient()) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/agents/agent/loop/new"]}>
        <Routes>
          <Route path="/agents/:agentId/loop/new" element={<NewLoopPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.type(screen.getByRole("textbox", { name: "Loop name" }), "Improve accuracy");
  await user.click(await screen.findByRole("checkbox", { name: "accuracy@1" }));
  return user;
}

// Approve, then "Get prompt". Gives the handoff prompt that the handoff panel shows.
async function approveAndGetPrompt(user: ReturnType<typeof userEvent.setup>) {
  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  await waitFor(() => expect(approve.disabled).toBe(false));
  await user.click(approve);
  const getPrompt = screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" });
  await waitFor(() => expect(getPrompt.disabled).toBe(false));
  await user.click(getPrompt);
  return screen.getByText(/^Start this approved Evalve Loop/);
}

it("clears all Advanced overrides on a Rigor change and approves the new Target rule", async () => {
  const user = await fillSetup();

  const advanced = screen.getByText("Advanced settings");
  await user.click(advanced);
  const overrides = [
    { name: "Runs per Experiment", value: "7" },
    { name: "Reliability attempts", value: "4" },
    { name: "Improvement over Control (% of the shortfall)", value: "30" },
    { name: "Absolute target (%)", value: "80" },
  ];
  for (const { name, value } of overrides) {
    const input = screen.getByRole<HTMLInputElement>("textbox", { name });
    await user.type(input, value);
    expect(input.value).toBe(value);
  }

  await user.click(screen.getByRole("radio", { name: "High" }));

  expect(advanced.closest("details")?.open).toBe(true);
  for (const { name } of overrides) {
    expect(screen.getByRole<HTMLInputElement>("textbox", { name }).value).toBe("");
  }
  expect(screen.getByRole("status").textContent).toBe(
    "Cleared overrides for Runs per Experiment, Reliability attempts, Target. Using High defaults.",
  );

  const prompt = (await approveAndGetPrompt(user)).textContent ?? "";
  // The approved setup, with no n, k or Target line of the cleared overrides. High Rigor for a cohort of 7 cases.
  expect(prompt.split("\n\n").slice(1)).toEqual([
    "Needs Evalve MCP v0.7. If the `evalve_*` tools are missing, or a reply starts with a version warning, start nothing and tell me to use the install commands on the New Loop page.",
    [
      "Loop name: Improve accuracy",
      "Agent version: agent@1",
      "Cohort version ID: cohort-v1",
      "Evaluators: accuracy@1",
      "Allowed changes: system_prompt",
      "Allowed models: []",
      "Rigor: high",
      "Improvement over Control: 0.9",
      "Experiment limit: 6",
      "Budget (USD): 5",
    ].join("\n"),
    "For reference, not a value to send: with a Control of 60%, the Target is 96%. High Rigor gives 10 Runs per Experiment and k = 3 for this cohort.",
  ]);
});

it("loads by version UUID, preserves the change scope, and lets the Teammate explicitly proceed with prompt changes", async () => {
  backend.versions.push({ id: "agent-v2", version: 2 });
  let finishOtherVersion!: (catalog: ModelCatalog) => void;
  const otherVersion = new Promise<ModelCatalog>((resolve) => { finishOtherVersion = resolve; });
  backend.catalog.mockImplementation(async (id) => id === "agent-v1" ? otherVersion : readyCatalog(id, ["gpt-4.1"]));
  const user = await fillSetup();
  const model = screen.getByRole("checkbox", { name: "Model" });
  const version = screen.getByRole<HTMLSelectElement>("combobox", { name: "Agent version" });
  await waitFor(() => expect(version.value).toBe("agent-v2"));
  await user.selectOptions(version, "agent-v1");
  await user.selectOptions(version, "agent-v2");
  expect(backend.catalog).not.toHaveBeenCalled();

  await user.click(model);
  expect(await screen.findByText("gpt-4.1")).toBeTruthy();

  await user.selectOptions(version, "agent-v1");
  expect(await screen.findByText("Loading compatible models…")).toBeTruthy();
  expect(screen.queryByText("gpt-4.1")).toBeNull();
  expect(model.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Approve" }).disabled).toBe(true);

  const message = "The model catalog expired. Refresh it to enable model changes.";
  finishOtherVersion({ ...readyCatalog("agent-v1", []), status: "stale", message });
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Approve" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Retry loading models" })).toBeNull();
  expect(backend.catalog.mock.calls).toEqual([["agent-v2"], ["agent-v1"]]);

  await user.click(model);
  const prompt = await approveAndGetPrompt(user);
  expect(prompt.textContent).toContain("\nAgent version: agent@1\n");
  expect(prompt.textContent).toContain("\nAllowed changes: system_prompt\nAllowed models: []\n");
  expect(backend.catalog).toHaveBeenCalledTimes(2);
});

it("retries a failed catalog read for the same version and preserves the filled setup", async () => {
  backend.catalog.mockRejectedValueOnce(new Error("Network error"));
  const user = await fillSetup();
  const model = screen.getByRole("checkbox", { name: "Model" });
  await user.click(model);

  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  const retry = await screen.findByRole("button", { name: "Retry loading models" });
  expect(approve.disabled).toBe(true);
  await user.click(retry);

  expect(await screen.findByText("gpt-4.1")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry loading models" })).toBeNull();
  expect(approve.disabled).toBe(false);
  expect(backend.catalog.mock.calls).toEqual([["agent-v1"], ["agent-v1"]]);
  expect(model.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "accuracy@1", checked: true })).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Loop name" }).value).toBe("Improve accuracy");
});

it("keeps IDs visible during a catalog refresh and checks them again at Approve", async () => {
  const queryClient = createQueryClient();
  const user = await fillSetup(queryClient);
  await user.click(screen.getByRole("checkbox", { name: "Model" }));
  expect(await screen.findByText("gpt-4.1")).toBeTruthy();

  let finishRefresh!: (catalog: ModelCatalog) => void;
  backend.catalog.mockImplementationOnce(() => new Promise((resolve) => { finishRefresh = resolve; }));
  const refresh = queryClient.refetchQueries({ queryKey: ["model-catalog", "agent-v1"] });
  await waitFor(() => expect(backend.catalog).toHaveBeenCalledTimes(2));
  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  expect(screen.getByText("gpt-4.1")).toBeTruthy();
  expect(screen.queryByText("Loading compatible models…")).toBeNull();
  expect(approve.disabled).toBe(false);

  backend.catalog.mockResolvedValueOnce(readyCatalog("agent-v1", ["gpt-4.1-mini"]));
  await user.click(approve);
  expect(await screen.findByText("The allowed models changed. Review the current IDs and approve again.")).toBeTruthy();
  finishRefresh(readyCatalog("agent-v1", ["gpt-4.1"]));
  await refresh;

  expect(backend.catalog.mock.calls).toEqual([["agent-v1"], ["agent-v1"], ["agent-v1"]]);
  expect(screen.getByText("gpt-4.1-mini")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" }).disabled).toBe(true);
});

it("requires another approval after the catalog IDs change and freezes the reviewed list for the Handoff", async () => {
  const queryClient = createQueryClient();
  const user = await fillSetup(queryClient);
  const model = screen.getByRole("checkbox", { name: "Model" });
  await user.click(model);
  expect(await screen.findByText("gpt-4.1")).toBeTruthy();
  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  const getPrompt = screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" });
  const ids = ["gpt-4.1-mini", "provider/model:exact"];
  backend.catalog.mockResolvedValueOnce(readyCatalog("agent-v1", ids));
  await user.click(approve);

  expect(await screen.findByText("The allowed models changed. Review the current IDs and approve again.")).toBeTruthy();
  expect(model.getAttribute("aria-checked")).toBe("true");
  expect(getPrompt.disabled).toBe(true);
  const shownIds = () => within(screen.getByRole("list", { name: "Allowed models" })).getAllByRole("listitem").map((item) => item.textContent);
  expect(shownIds()).toEqual(ids);

  const checkedAt = "2026-12-08T23:00:00Z";
  backend.catalog.mockResolvedValueOnce(readyCatalog("agent-v1", ids, checkedAt));
  const prompt = await approveAndGetPrompt(user);
  expect(screen.getByText("Checked").querySelector("time")?.getAttribute("datetime")).toBe(checkedAt);

  backend.catalog.mockResolvedValueOnce(readyCatalog("agent-v1", ["gpt-4o-mini"]));
  await queryClient.refetchQueries({ queryKey: ["model-catalog", "agent-v1"] });
  expect(shownIds()).toEqual(ids);
  await user.click(screen.getByRole("button", { name: "Copy prompt" }));
  expect(await navigator.clipboard.readText()).toBe(prompt.textContent);
  expect(prompt.textContent).toContain(`\nAllowed models: ${JSON.stringify(ids)}\n`);
});

it("unlocks the setup if a ready catalog becomes unavailable during Approve", async () => {
  const user = await fillSetup();
  const model = screen.getByRole("checkbox", { name: "Model" });
  await user.click(model);
  expect(await screen.findByText("gpt-4.1")).toBeTruthy();

  const message = "Evalve could not verify the replay binding in Kitaru.";
  backend.catalog.mockResolvedValueOnce({ ...readyCatalog("agent-v1", []), status: "unavailable", message });
  await user.click(screen.getByRole("button", { name: "Approve" }));

  expect(await screen.findByText(message)).toBeTruthy();
  expect(model.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Loop name" }).disabled).toBe(false);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" }).disabled).toBe(true);
  expect(screen.queryByRole("list", { name: "Allowed models" })).toBeNull();
});

it("reads the backend version again at Approve, for a page that was open during a backend upgrade", async () => {
  const user = await fillSetup();
  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  await waitFor(() => expect(approve.disabled).toBe(false));

  backend.version = "0.8.1";
  const prompt = await approveAndGetPrompt(user);
  expect(prompt.textContent).toContain("\n\nNeeds Evalve MCP v0.8. ");
  const help = screen.getByText("Install or update the Evalve MCP (v0.8.1)").closest("details")!;
  expect(help.querySelector("pre")?.textContent).toContain("evalve-backend@v0.8.1#subdirectory=evalve-mcp");
});

it("unlocks the setup when the backend does not answer at Approve, and approves nothing", async () => {
  const user = await fillSetup();
  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  await waitFor(() => expect(approve.disabled).toBe(false));

  backend.version = null;
  await user.click(approve);
  expect(await screen.findByText("Could not reach the Evalve backend.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" }).disabled).toBe(true);
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Loop name" }).disabled).toBe(false);
  expect(screen.queryByText(/^Start this approved Evalve Loop/)).toBeNull();

  backend.version = "0.7.0";
  await user.click(screen.getByRole("button", { name: "Read the Evalve backend again" }));
  await waitFor(() => expect(approve.disabled).toBe(false));
  expect(screen.queryByRole("button", { name: "Read the Evalve backend again" })).toBeNull();
});

it("keeps the install help closed below the handoff prompt, and copies its commands without a change to the handoff prompt", async () => {
  const user = await fillSetup();
  expect(screen.queryByText(/^Install or update the Evalve MCP/)).toBeNull();
  const prompt = await approveAndGetPrompt(user);

  const summary = screen.getByText("Install or update the Evalve MCP (v0.7.0)");
  const help = summary.closest("details")!;
  expect(help.open).toBe(false);
  expect(prompt.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  await user.click(summary);
  expect(help.open).toBe(true);
  const commands = [
    'uv add "evalve-mcp @ git+https://github.com/evalve-app/evalve-backend@v0.7.0#subdirectory=evalve-mcp"',
    `uv run evalve-mcp setup --server ${window.location.origin}/evalve`,
  ].join("\n");
  expect(help.querySelector("pre")?.textContent).toBe(commands);
  expect(help.textContent).toContain("Run them in the agent project, set KITARU_API_KEY, then start the coding agent again.");

  await user.click(screen.getByRole("button", { name: "Copy commands" }));
  expect(await navigator.clipboard.readText()).toBe(commands);
  expect(await screen.findByRole("button", { name: "Commands copied" })).toBeTruthy();

  // The copy of the commands is not the copy of the handoff prompt.
  await user.click(screen.getByRole("button", { name: "Copy prompt" }));
  expect(await screen.findByRole("button", { name: "Prompt copied" })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe(prompt.textContent);
  expect(prompt.closest(".dimmed")).not.toBeNull();
  expect(help.closest(".dimmed")).toBeNull();

  // The install commands replace the handoff prompt on the clipboard. The Teammate can copy it again,
  // and the page keeps waiting for the Loop.
  await user.click(screen.getByRole("button", { name: /^(Copy commands|Commands copied)$/ }));
  expect(await navigator.clipboard.readText()).toBe(commands);
  await user.click(await screen.findByRole("button", { name: "Copy prompt again" }, { timeout: 4000 }));
  expect(await navigator.clipboard.readText()).toBe(prompt.textContent);
  expect(await screen.findByRole("button", { name: "Prompt copied" })).toBeTruthy();
  expect(screen.getByText("Waiting for your coding agent to start the Loop.")).toBeTruthy();
}, 15000);

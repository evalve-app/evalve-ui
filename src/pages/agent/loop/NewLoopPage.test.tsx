// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { NewLoopPage } from "./NewLoopPage";

vi.mock("../../../api/client", () => ({
  getCurrentAccount: async () => ({ id: "account" }),
  listAgentVersions: async () => [{ id: "agent-v1", version: 1 }],
  listExperiments: async () => [],
  listEvaluators: async () => [{ name: "accuracy", latest_version: 1 }],
}));

vi.mock("../../../api/evalve", () => ({
  getBackendVersion: async () => "0.7.0",
  listAllLoops: async () => [],
}));

vi.mock("../../../lib/useCohorts", () => ({
  useCohorts: () => ({
    cohorts: { data: [{ id: "cohort", name: "Tutor sessions" }] },
    versionsByCohort: { cohort: [{ id: "cohort-v1", version: 1, session_count: 7 }] },
  }),
}));

afterEach(cleanup);

it("clears all Advanced overrides on a Rigor change and approves the new Target rule", async () => {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/agents/agent/loop/new"]}>
        <Routes>
          <Route path="/agents/:agentId/loop/new" element={<NewLoopPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await user.type(screen.getByRole("textbox", { name: "Loop name" }), "Improve accuracy");
  await user.click(await screen.findByRole("checkbox", { name: "accuracy@1" }));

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

  const approve = screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });
  await waitFor(() => expect(approve.disabled).toBe(false));
  await user.click(approve);
  const getPrompt = screen.getByRole<HTMLButtonElement>("button", { name: "Get prompt" });
  await waitFor(() => expect(getPrompt.disabled).toBe(false));
  await user.click(getPrompt);

  const prompt = screen.getByText(/^Run this Evalve Loop/).textContent ?? "";
  const parameters = JSON.parse(prompt.split("\`\`\`json\n")[1].split("\n\`\`\`")[0]);
  expect(parameters).toEqual({
    name: "Improve accuracy",
    agent_version: "agent@1",
    cohort_version_id: "cohort-v1",
    evaluators: [{ ref: "accuracy@1" }],
    allowed_changes: ["system_prompt"],
    rigor: "high",
    improvement_over_control: "0.9",
    max_experiments: 6,
    budget_usd: "5",
  });
});

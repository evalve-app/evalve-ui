// Handoff prompts: text that the app writes for a person to paste into a
// coding agent. The app creates nothing; the coding agent does the work.
// These handoffs use the bundled Evalve investigation skill.

export type HandoffPrompt = { title: string; description: string; prompt: string };

type AgentRef = { id: string; name: string };

const agentRef = (agent: AgentRef) => `agent "${agent.name}" (id ${agent.id})`;
const originContext = (origin: string) => `Evalve dashboard origin: ${origin}.`;

export function newAgentPrompt(dashboardOrigin: string): string {
  return "Use the `evalve-investigation` skill to connect the agent in this repository to Kitaru and get it ready for investigation. " +
    "Inspect the repository and the configured Kitaru environment first. Reuse any existing agent registration or sessions, " +
    "and choose the smallest supported path to bring in relevant traces. If an export, provider access, or another prerequisite " +
    "is missing, ask me for the single smallest thing you need. Once sessions are usable, show me the next useful investigation step. " +
    originContext(dashboardOrigin);
}

export function newCohortPrompt(agent: AgentRef, dashboardOrigin: string): HandoffPrompt {
  return {
    title: "Create a cohort from reviewed sessions",
    description: "Evalve writes the prompt. Your coding agent runs the interview in the terminal.",
    prompt:
      `Use the \`evalve-investigation\` skill to review four varied sessions from ${agentRef(agent)}. ` +
      "Begin the read-only analysis immediately. Lead with the most consequential observable behavior you find, whether problematic or unexpectedly effective. " +
      "Explain why it matters and cite the supporting sessions and trace evidence. Include a relevant counterexample or the main uncertainty. " +
      "Then give me two options: investigate this behavior across more sessions, or turn it into a versioned cohort. " +
      "If I choose the cohort, propose its exact behavior definition and session membership, then ask once before creating it. " +
      originContext(dashboardOrigin),
  };
}

export function newInvestigationPrompt(agent: AgentRef, dashboardOrigin: string): HandoffPrompt {
  return {
    title: "Start a new investigation",
    description: "Evalve writes the prompt. Your coding agent prepares the review worklist in the terminal.",
    prompt:
      `Use the \`evalve-investigation\` skill to start a new investigation of ${agentRef(agent)}. ` +
      "Review its existing investigations and recorded sessions first. If I name a session I want to understand, start there; otherwise select a small, varied sample. " +
      "Create the smallest useful ordered worklist. Give each session an issue-focused observation question that asks which agent behaviors may have harmed the outcome and requests supporting trace evidence. " +
      "If I named a suspected behavior, add one focused question that tests it without assuming it occurred. " +
      "If an existing investigation already covers the same work, direct me to it instead. Otherwise create the investigation, then give me the Evalve preview link. " +
      originContext(dashboardOrigin),
  };
}

// Kitaru's own Evaluators page has no such dialog. This text comes from the
// Kitaru-UI prototype (capstone-prototypes/Kitaru-UI).
export function newEvaluatorPrompt(dashboardOrigin: string): HandoffPrompt {
  return {
    title: "Draft an evaluator from your recorded sessions",
    description: "Evalve writes the prompt. Your coding agent runs the interview in the terminal.",
    prompt:
      "Use the `evalve-investigation` skill to help me define one new Kitaru evaluator from evidence I have already recorded. " +
      "Start by looking at my agents, finished investigations, cohorts and the evaluators already registered. " +
      "Recommend the single most useful evaluator, say which evidence it comes from and what behavior it would check. " +
      "If two options are about equally good, show both and let me pick. Confirm with me once before registering anything. " +
      originContext(dashboardOrigin),
  };
}

// The summary page of an investigation hands the review back to the coding agent.
export function resumeInvestigationPrompt(agentId: string, investigation: { id: string; name: string }, dashboardOrigin: string): string {
  return `Use the \`evalve-investigation\` skill to resume investigation "${investigation.name}" (ID ${investigation.id}) for agent ID ${agentId}. ` +
    "Re-read the saved answers and verdicts, then help me choose the next investigation or cohort step. " +
    originContext(dashboardOrigin);
}

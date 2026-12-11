import { describe, expect, it } from "vitest";
import { answerChange, investigationRows, nextInvestigationStatus, type InvestigationInput } from "./investigations";

const investigation = (name: string, updated: string, over: Partial<InvestigationInput> = {}): InvestigationInput => ({ id: name, name, description: null, status: "pending", total_sessions: 0, completed_sessions: 0, updated, ...over });

describe("investigationRows", () => {
  it("puts the investigation that changed last first", () => {
    const rows = investigationRows([investigation("refunds", "2026-11-01T10:00:00Z"), investigation("late-fees", "2026-11-09T10:00:00Z"), investigation("returns", "2026-11-05T10:00:00Z")]);
    expect(rows.map((r) => r.name)).toEqual(["late-fees", "returns", "refunds"]);
  });

  it("shows how many sessions have a verdict", () => {
    const [row] = investigationRows([investigation("refunds", "2026-11-01T10:00:00Z", { total_sessions: 12, completed_sessions: 3 })]);
    expect(row.reviewed).toBe("3 of 12");
  });

  it("gives each status a tone for its dot", () => {
    const rows = investigationRows([
      investigation("a", "2026-11-03T10:00:00Z", { status: "pending" }),
      investigation("b", "2026-11-02T10:00:00Z", { status: "in_progress" }),
      investigation("c", "2026-11-01T10:00:00Z", { status: "completed" }),
    ]);
    expect(rows.map((r) => r.statusTone)).toEqual(["muted", "warning", "success"]);
  });

  it("writes the status in words", () => {
    const rows = investigationRows([
      investigation("a", "2026-11-03T10:00:00Z", { status: "pending" }),
      investigation("b", "2026-11-02T10:00:00Z", { status: "in_progress" }),
      investigation("c", "2026-11-01T10:00:00Z", { status: "completed" }),
    ]);
    expect(rows.map((r) => r.statusLabel)).toEqual(["Pending", "In progress", "Completed"]);
  });
});

describe("answerChange", () => {
  it("creates the first answer and skips an empty one", () => {
    expect(answerChange(null, " refund loops twice ")).toBe("create");
    expect(answerChange(null, "   ")).toBe("none");
  });

  it("replaces a changed answer and deletes an emptied one", () => {
    expect(answerChange("loops twice", "loops three times")).toBe("update");
    expect(answerChange("loops twice", "")).toBe("delete");
  });

  it("does nothing when only spaces around the saved text changed", () => {
    expect(answerChange("loops twice", " loops twice ")).toBe("none");
  });
});

describe("nextInvestigationStatus", () => {
  it("starts the investigation at the first verdict", () => {
    expect(nextInvestigationStatus("pending", 3, 1)).toBe("in_progress");
    expect(nextInvestigationStatus("in_progress", 3, 2)).toBeNull();
  });

  it("completes the investigation when every session has a verdict", () => {
    expect(nextInvestigationStatus("in_progress", 3, 3)).toBe("completed");
    expect(nextInvestigationStatus("pending", 1, 1)).toBe("completed");
  });

  it("keeps a completed investigation completed, and an empty one as it is", () => {
    expect(nextInvestigationStatus("completed", 3, 2)).toBeNull();
    expect(nextInvestigationStatus("pending", 0, 0)).toBeNull();
  });
});

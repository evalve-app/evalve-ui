import { describe, expect, it } from "vitest";
import { cachedPromptDiff, diffLines, promptDiff } from "./diff";

const lines = (count: number, word = "line") => Array.from({ length: count }, (_, i) => `${word} ${i + 1}`);

describe("the line diff of two prompts", () => {
  it("keeps the unchanged lines before and after a change in the middle of a long prompt", () => {
    const before = [...lines(2000), "Refund.", ...lines(2000, "end")].join("\n");
    const after = [...lines(2000), "Refund in full.", ...lines(2000, "end")].join("\n");
    const diff = promptDiff(before, after);
    expect(diff.exact).toBe(true);
    expect(diff.countLine).toBe("1 line added · 1 removed · 4000 unchanged");
    expect(diff.lines[2000]).toEqual({ kind: "del", oldNumber: 2001, newNumber: null, sign: "−", text: "Refund." });
    expect(diff.lines[2001]).toEqual({ kind: "add", oldNumber: null, newNumber: 2001, sign: "+", text: "Refund in full." });
    expect(diff.lines.at(-1)).toEqual({ kind: "same", oldNumber: 4001, newNumber: 4001, sign: " ", text: "end 2000" });
  });

  it("finds the common lines inside a changed block", () => {
    expect(diffLines("a\nb\nc\nd", "a\nx\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "x" },
      { kind: "same", text: "c" },
      { kind: "same", text: "d" },
    ]);
  });

  it("does not compare line by line when the changed block is too long, and says so", () => {
    const before = ["Same start.", ...lines(1500, "old"), "Same end."].join("\n");
    const after = ["Same start.", ...lines(1500, "new"), "Same end."].join("\n");
    const diff = promptDiff(before, after);
    expect(diff.exact).toBe(false);
    expect(diff.countLine).toBe("1500 lines added · 1500 removed · 2 unchanged · too long to compare line by line");
    expect(diff.lines.slice(1, 1501).every((l) => l.kind === "del")).toBe(true);
    expect(diff.lines.slice(1501, 3001).every((l) => l.kind === "add")).toBe(true);
    expect(diff.lines.at(-1)).toMatchObject({ kind: "same", text: "Same end." });
  });

  it("keeps the diff of a pair of prompts, so a panel that renders again does not build it again", () => {
    expect(cachedPromptDiff("Refund.", "Refund in full.")).toBe(cachedPromptDiff("Refund.", "Refund in full."));
    expect(cachedPromptDiff("Refund.", "Refund in full.")).not.toBe(cachedPromptDiff("Refund.", "Refund now."));
  });
});

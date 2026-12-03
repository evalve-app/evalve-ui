import type { PromptDiffLine } from "../../../lib/diff";

// The lines of a prompt diff (`promptDiff` in diff.ts), each with its old and
// new number and its sign. The Agent diff section of a Skill Loop and the
// Experiment detail of a backend Loop show it.
export function PromptDiffLines({ lines, className }: { lines: PromptDiffLine[]; className?: string }) {
  return (
    <div className={className ? `agent-diff-lines ${className}` : "agent-diff-lines"} role="group" aria-label="System prompt diff">
      {lines.map((l, i) => (
        <div key={i} className={`agent-diff-line ${l.kind}`}>
          <span className="agent-diff-num" aria-hidden>
            {l.oldNumber ?? ""}
          </span>
          <span className="agent-diff-num" aria-hidden>
            {l.newNumber ?? ""}
          </span>
          <span className="agent-diff-sign" aria-label={l.kind === "add" ? "added" : l.kind === "del" ? "removed" : undefined}>
            {l.sign}
          </span>
          <span className="agent-diff-text">{l.text}</span>
        </div>
      ))}
    </div>
  );
}

// Line diff (longest common subsequence). The lines that both sides start and
// end with are the same, so the table covers only the changed block between
// them. A changed block above MAX_LCS_CELLS (about 1000 by 1000 lines) shows
// as every old line removed and then every new line added, not line by line.
export type DiffLine = { kind: "same" | "add" | "del"; text: string };

const MAX_LCS_CELLS = 1_000_000;

function lineDiff(a: string[], b: string[]): { lines: DiffLine[]; exact: boolean } {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: DiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const n = endA - start;
  const m = endB - start;
  const exact = (n + 1) * (m + 1) <= MAX_LCS_CELLS;
  if (!exact) {
    for (let i = start; i < endA; i++) out.push({ kind: "del", text: a[i] });
    for (let j = start; j < endB; j++) out.push({ kind: "add", text: b[j] });
  } else {
    // lcs[i * w + j]: the LCS length of the block from old line i and new line j on.
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[start + i] === b[start + j]) {
        out.push({ kind: "same", text: a[start + i] });
        i++;
        j++;
      } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
        out.push({ kind: "del", text: a[start + i++] });
      } else {
        out.push({ kind: "add", text: b[start + j++] });
      }
    }
    while (i < n) out.push({ kind: "del", text: a[start + i++] });
    while (j < m) out.push({ kind: "add", text: b[start + j++] });
  }
  for (let i = endA; i < a.length; i++) out.push({ kind: "same", text: a[i] });
  return { lines: out, exact };
}

export function diffLines(before: string, after: string): DiffLine[] {
  return lineDiff(before.split("\n"), after.split("\n")).lines;
}

// One line of a prompt diff, with its numbers on each side. A removed line
// has no new number, an added line has no old number.
export type PromptDiffLine = { kind: DiffLine["kind"]; oldNumber: number | null; newNumber: number | null; sign: "+" | "−" | " "; text: string };

// A full prompt with its diff against the prompt before it. `diff` is the
// line diff itself, `lines` numbers each line, and `countLine` gives the
// numbers of added, removed and unchanged lines. `exact` is false when the
// changed block was too long to compare line by line.
export type PromptDiff = { diff: DiffLine[]; lines: PromptDiffLine[]; countLine: string; exact: boolean };

// A final newline ends the last line. It is not one more empty line.
const withoutFinalNewline = (text: string) => (text.endsWith("\n") ? text.slice(0, -1) : text);

export function promptDiff(before: string, after: string): PromptDiff {
  const { lines: diff, exact } = lineDiff(withoutFinalNewline(before).split("\n"), withoutFinalNewline(after).split("\n"));
  let oldNumber = 0;
  let newNumber = 0;
  const lines = diff.map((l): PromptDiffLine => {
    if (l.kind === "add") return { kind: l.kind, oldNumber: null, newNumber: ++newNumber, sign: "+", text: l.text };
    if (l.kind === "del") return { kind: l.kind, oldNumber: ++oldNumber, newNumber: null, sign: "−", text: l.text };
    return { kind: l.kind, oldNumber: ++oldNumber, newNumber: ++newNumber, sign: " ", text: l.text };
  });
  const count = (kind: DiffLine["kind"]) => lines.filter((l) => l.kind === kind).length;
  const added = count("add");
  const countLine = `${added} ${added === 1 ? "line" : "lines"} added · ${count("del")} removed · ${count("same")} unchanged${exact ? "" : " · too long to compare line by line"}`;
  return { diff, lines, countLine, exact };
}

// The last few prompt diffs, newest last. A detail panel renders again on each
// Loop poll, and can close and open again; it reads its diff from here.
const PROMPT_DIFFS_KEPT = 16;
const promptDiffs = new Map<string, PromptDiff>();

export function cachedPromptDiff(before: string, after: string): PromptDiff {
  const key = `${before}\u0000${after}`;
  const kept = promptDiffs.get(key);
  if (kept) {
    promptDiffs.delete(key);
    promptDiffs.set(key, kept);
    return kept;
  }
  const diff = promptDiff(before, after);
  promptDiffs.set(key, diff);
  if (promptDiffs.size > PROMPT_DIFFS_KEPT) promptDiffs.delete(promptDiffs.keys().next().value!);
  return diff;
}

// Keep only changed lines plus `context` unchanged lines around them.
export function withContext(lines: DiffLine[], context = 2): Array<DiffLine | { kind: "gap"; count: number }> {
  const keep = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.kind !== "same") for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true;
  });
  const out: Array<DiffLine | { kind: "gap"; count: number }> = [];
  let gap = 0;
  lines.forEach((l, i) => {
    if (keep[i]) {
      if (gap) out.push({ kind: "gap", count: gap });
      gap = 0;
      out.push(l);
    } else gap++;
  });
  if (gap) out.push({ kind: "gap", count: gap });
  return out;
}

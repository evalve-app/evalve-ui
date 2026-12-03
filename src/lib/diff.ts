// Line diff (longest common subsequence). Enough for prompts of a few hundred lines.
export type DiffLine = { kind: "same" | "add" | "del"; text: string };

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: "del", text: a[i++] });
    } else {
      out.push({ kind: "add", text: b[j++] });
    }
  }
  while (i < n) out.push({ kind: "del", text: a[i++] });
  while (j < m) out.push({ kind: "add", text: b[j++] });
  return out;
}

// One line of a prompt diff, with its numbers on each side. A removed line
// has no new number, an added line has no old number.
export type PromptDiffLine = { kind: DiffLine["kind"]; oldNumber: number | null; newNumber: number | null; sign: "+" | "−" | " "; text: string };

// A full prompt with its diff against the prompt before it. `diff` is the
// line diff itself, `lines` numbers each line, and `countLine` gives the
// numbers of added, removed and unchanged lines.
export type PromptDiff = { diff: DiffLine[]; lines: PromptDiffLine[]; countLine: string };

// A final newline ends the last line. It is not one more empty line.
const withoutFinalNewline = (text: string) => (text.endsWith("\n") ? text.slice(0, -1) : text);

export function promptDiff(before: string, after: string): PromptDiff {
  const diff = diffLines(withoutFinalNewline(before), withoutFinalNewline(after));
  let oldNumber = 0;
  let newNumber = 0;
  const lines = diff.map((l): PromptDiffLine => {
    if (l.kind === "add") return { kind: l.kind, oldNumber: null, newNumber: ++newNumber, sign: "+", text: l.text };
    if (l.kind === "del") return { kind: l.kind, oldNumber: ++oldNumber, newNumber: null, sign: "−", text: l.text };
    return { kind: l.kind, oldNumber: ++oldNumber, newNumber: ++newNumber, sign: " ", text: l.text };
  });
  const count = (kind: DiffLine["kind"]) => lines.filter((l) => l.kind === kind).length;
  const added = count("add");
  return { diff, lines, countLine: `${added} ${added === 1 ? "line" : "lines"} added · ${count("del")} removed · ${count("same")} unchanged` };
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

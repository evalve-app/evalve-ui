import { expect, it, vi } from "vitest";
import { collectReplay } from "./loopEvidence";

const id = "replay-1";
const first = { replay_id: id, offset: 0, revision: "abc", text: '{"replay_id":"replay-1",', total_characters: 40, next_offset: 24 };
const last = { ...first, offset: 24, text: '"reply":"Example"}', next_offset: null };

it("reconstructs an oversized Replay and pins each continuation to its first revision", async () => {
  const read = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(last);
  await expect(collectReplay(id, read)).resolves.toEqual({ replay_id: id, reply: "Example" });
  expect(read.mock.calls).toEqual([[0, undefined], [24, "abc"]]);
});

it("rejects a changed Replay revision and a chunk that never advances", async () => {
  const read = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce({ ...last, revision: "def" });
  await expect(collectReplay(id, read)).rejects.toThrow("The Replay changed");
  await expect(collectReplay(id, async () => ({ ...first, next_offset: 0 }))).rejects.toThrow("did not advance");
});

import type { components } from "../api/evalve-schema";

export type ReplayEvidence = components["schemas"]["ReplayEvidence"];
type ReplayChunk = components["schemas"]["ReplayChunk"];

export async function collectReplay(
  replayId: string,
  read: (offset: number, revision: string | undefined) => Promise<ReplayChunk>,
): Promise<ReplayEvidence> {
  const chunks: string[] = [];
  let revision: string | undefined;
  let offset: number | null = 0;
  while (offset != null) {
    const chunk = await read(offset, revision);
    if (chunk.replay_id !== replayId || chunk.offset !== offset || (revision && chunk.revision !== revision)) {
      throw new Error("The Replay changed while its evidence was loading.");
    }
    if (chunk.next_offset != null && chunk.next_offset <= offset) throw new Error("The Replay chunk did not advance.");
    revision = chunk.revision;
    chunks.push(chunk.text);
    offset = chunk.next_offset;
  }
  const replay: ReplayEvidence = JSON.parse(chunks.join(""));
  if (replay?.replay_id !== replayId) throw new Error("The Replay evidence could not be read.");
  return replay;
}

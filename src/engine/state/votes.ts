import type { PlayerId } from "@/infra/ids";

type VoteTarget = PlayerId | "abstain";

interface VoteTally {
  day: number;
  round: number;
  votes: Record<PlayerId, VoteTarget>;
}

function createVoteTally(day: number, round: number = 1): VoteTally {
  return {
    day,
    round,
    votes: {}
  };
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`votes.ts self-check failed: ${msg}`);
  };

  const tally = createVoteTally(1);
  assert(tally.day === 1, `VoteTally day should be 1`);
  assert(tally.round === 1, `VoteTally round should default to 1`);
  assert(tally.votes !== undefined, `VoteTally votes should be defined`);
  assert(tally.votes !== null, `VoteTally votes should not be null`);
  assert(Object.keys(tally.votes).length === 0, `VoteTally votes should be empty object`);

  const json = JSON.stringify(tally);
  assert(json === `{"day":1,"round":1,"votes":{}}`, `JSON serialization should match expected`);

  const parsed = JSON.parse(json);
  assert(parsed.day === tally.day, `Round-trip should preserve day`);
  assert(parsed.round === tally.round, `Round-trip should preserve round`);
  assert(typeof parsed.votes === "object", `Round-trip should preserve votes as object`);
}

export type { VoteTarget, VoteTally };
export { createVoteTally, __selfCheck };
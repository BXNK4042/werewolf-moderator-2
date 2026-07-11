import type { PlayerId } from "@/infra/ids";
import type { Phase, StepId } from "./phase";
import type { AbilityId, ResolutionPriority } from "./role";

interface PendingAction {
  actorId: PlayerId;
  ability: AbilityId;
  targetIds: PlayerId[];
  priority: ResolutionPriority;
  receivedAt: { day: number; phase: Phase };
}

interface Turn {
  day: number;
  phase: Phase;
  step: StepId | null;
  pending: PendingAction[];
}

const INITIAL_TURN: Turn = {
  day: 1,
  phase: "setup",
  step: null,
  pending: []
};

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`turn.ts self-check failed: ${msg}`);
  };

  assert(INITIAL_TURN.day === 1, `INITIAL_TURN.day should be 1`);
  assert(INITIAL_TURN.phase === "setup", `INITIAL_TURN.phase should be "setup"`);
  assert(INITIAL_TURN.step === null, `INITIAL_TURN.step should be null`);
  assert(INITIAL_TURN.pending.length === 0, `INITIAL_TURN.pending should be empty array`);
  assert(Array.isArray(INITIAL_TURN.pending), `INITIAL_TURN.pending should be an array`);

  const turn: Turn = { ...INITIAL_TURN };
  turn.pending.push({
    actorId: "p1",
    ability: "nightKill",
    targetIds: ["p2"],
    priority: 10,
    receivedAt: { day: 1, phase: "night" }
  });

  assert(turn.pending.length === 1, `Turn should have one pending action`);
}

export type { PendingAction, Turn };
export { INITIAL_TURN, __selfCheck };
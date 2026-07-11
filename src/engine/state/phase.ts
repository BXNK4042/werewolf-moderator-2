type Phase =
  | "setup" | "roleReveal" | "firstNight" | "night" | "dawn"
  | "day" | "voting" | "execution" | "gameOver";

type StepId = string;

const PHASE_ORDER: readonly Phase[] = [
  "setup",
  "roleReveal",
  "firstNight",
  "night",
  "dawn",
  "day",
  "voting",
  "execution",
  "gameOver"
];

interface TransitionRule { from: Phase; to: Phase; }

const TRANSITIONS: readonly TransitionRule[] = [
  { from: "setup", to: "roleReveal" },
  { from: "roleReveal", to: "firstNight" },
  { from: "firstNight", to: "dawn" },
  { from: "night", to: "dawn" },
  { from: "dawn", to: "day" },
  { from: "day", to: "voting" },
  { from: "day", to: "night" },
  { from: "voting", to: "execution" },
  { from: "voting", to: "day" },
  { from: "execution", to: "night" },
  { from: "execution", to: "gameOver" },
  { from: "night", to: "gameOver" },
  { from: "day", to: "gameOver" }
];

function canTransition(from: Phase, to: Phase): boolean {
  return TRANSITIONS.some(t => t.from === from && t.to === to);
}

function isTerminal(phase: Phase): boolean {
  return phase === "gameOver";
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`phase.ts self-check failed: ${msg}`);
  };

  for (const phase of PHASE_ORDER) {
    if (phase === "gameOver") continue;
    assert(TRANSITIONS.some(t => t.from === phase), `Phase "${phase}" should have outgoing transitions`);
  }

  assert(!canTransition("night", "day"), `Cannot skip dawn: night → day should be false`);
  assert(isTerminal("gameOver"), `gameOver should be terminal`);
  assert(!isTerminal("night"), `night should not be terminal`);
}

export type { Phase, StepId, TransitionRule };
export { PHASE_ORDER, TRANSITIONS, canTransition, isTerminal, __selfCheck };
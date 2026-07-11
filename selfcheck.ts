import { __selfCheck as teamCheck } from "./src/engine/state/team";
import { __selfCheck as phaseCheck } from "./src/engine/state/phase";
import { __selfCheck as metadataCheck } from "./src/engine/state/metadata";
import { __selfCheck as roleCheck } from "./src/engine/state/role";
import { __selfCheck as playerCheck } from "./src/engine/state/player";
import { __selfCheck as effectsCheck } from "./src/engine/state/effects";
import { __selfCheck as turnCheck } from "./src/engine/state/turn";
import { __selfCheck as votesCheck } from "./src/engine/state/votes";
import { __selfCheck as gameStateCheck } from "./src/engine/state/gameState";
import { __selfCheck as selectorsCheck } from "./src/engine/state/selectors";

console.log("Running state layer self-checks...\n");

const checks = [
  { name: "team.ts", fn: teamCheck },
  { name: "phase.ts", fn: phaseCheck },
  { name: "metadata.ts", fn: metadataCheck },
  { name: "role.ts", fn: roleCheck },
  { name: "player.ts", fn: playerCheck },
  { name: "effects.ts", fn: effectsCheck },
  { name: "turn.ts", fn: turnCheck },
  { name: "votes.ts", fn: votesCheck },
  { name: "gameState.ts", fn: gameStateCheck },
  { name: "selectors.ts", fn: selectorsCheck }
];

let passed = 0;
let failed = 0;

for (const check of checks) {
  try {
    check.fn();
    console.log(`✓ ${check.name}`);
    passed++;
  } catch (error) {
    console.error(`✗ ${check.name}`);
    console.error(`  ${error instanceof Error ? error.message : String(error)}`);
    failed++;
  }
}

console.log(`\n${passed} passed, ${failed} failed`);

if (failed > 0) {
  process.exit(1);
}
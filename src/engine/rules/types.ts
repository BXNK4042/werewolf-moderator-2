import type { GameState } from "@/engine/state/gameState";
import type { PlayerId } from "@/infra/ids";
import type { Rng } from "@/infra/rng";
import type { IdGenerator } from "@/infra/ids";
import type { GameConfig } from "@/infra/config";
import type { Phase } from "@/engine/state/phase";
import type { RoleRegistry } from "@/engine/roles/registry";
import type { Player } from "@/engine/state/player";

type JournalKind =
  | "playerDied" | "roleChanged" | "effectApplied" | "effectExpired"
  | "phaseAdvanced" | "info";

interface JournalEntry {
  kind: JournalKind;
  playerId?: PlayerId;
  detail?: unknown;
}

interface RuleResult {
  state: GameState;
  journal: JournalEntry[];
}

interface RuleContext {
  state: GameState;
  registry: RoleRegistry;
  rng: Rng;
  id: IdGenerator;
  config: GameConfig;
  now: { day: number; phase: Phase };
}

function result(state: GameState, journal: JournalEntry[] = []): RuleResult {
  return { state, journal };
}

function mergeResults(state: GameState, results: RuleResult[]): RuleResult {
  let s = state;
  const journal: JournalEntry[] = [];
  for (const r of results) {
    s = r.state;
    journal.push(...r.journal);
  }
  return { state: s, journal };
}

function updatePlayer(
  state: GameState,
  id: PlayerId,
  patch: Partial<Player>
): GameState {
  return {
    ...state,
    players: state.players.map(p => (p.id === id ? { ...p, ...patch } : p))
  };
}

function ok(state: GameState, journal: JournalEntry[] = []): RuleResult {
  return { state, journal };
}

export type { JournalKind, JournalEntry, RuleResult, RuleContext };
export { result, mergeResults, updatePlayer, ok };

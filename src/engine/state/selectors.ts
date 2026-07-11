import type { GameState } from "./gameState";
import type { PlayerId, GameId } from "@/infra/ids";
import type { RoleId } from "./role";
import type { Team } from "./team";
import type { Player, SeatIndex } from "./player";
import type { Effect, EffectKind } from "./effects";
import type { VoteTally } from "./votes";
import type { GameResult } from "./gameState";
import { seatOf, neighbors } from "./player";
import { isExpired } from "./effects";

interface RoleLookup {
  getTeam(roleId: RoleId): Team;
}

function getPlayer(state: GameState, id: PlayerId): Player | null {
  return state.players.find(p => p.id === id) ?? null;
}

function isAlive(state: GameState, id: PlayerId): boolean {
  const player = getPlayer(state, id);
  return player ? player.alive : false;
}

function livingPlayers(state: GameState): Player[] {
  return state.players.filter(p => p.alive);
}

function deadPlayers(state: GameState): Player[] {
  return state.players.filter(p => !p.alive);
}

function playersByRole(state: GameState, roleId: RoleId): Player[] {
  return state.players.filter(p => p.roleId === roleId);
}

function livingCount(state: GameState): number {
  return state.players.filter(p => p.alive).length;
}

function teamOf(player: Player, registry: RoleLookup): Team {
  return registry.getTeam(player.roleId);
}

function livingForTeam(state: GameState, team: Team, registry: RoleLookup): Player[] {
  return livingPlayers(state).filter(p => teamOf(p, registry) === team);
}

function livingWerewolves(state: GameState, registry: RoleLookup): Player[] {
  return livingPlayers(state).filter(p => {
    const t = teamOf(p, registry);
    return t === "werewolf" || t === "vampire" || t === "cult";
  });
}

function neighborsOf(state: GameState, id: PlayerId): [PlayerId | null, PlayerId | null] {
  const seat = seatOf(state, id);
  if (seat === null) return [null, null];
  return neighbors(state, seat);
}

function effectsOn(state: GameState, targetId: PlayerId): Effect[] {
  return state.effects.filter(e => e.target === targetId);
}

function activeEffects(state: GameState, now: { day: number; phase: import("./phase").Phase }): Effect[] {
  return state.effects.filter(e => !isExpired(e, now));
}

function hasEffect(state: GameState, targetId: PlayerId, kind: EffectKind): boolean {
  return effectsOn(state, targetId).some(e => e.kind === kind && !isExpired(e, state.turn));
}

function currentVoteTally(state: GameState): VoteTally | null {
  if (state.votes.length === 0) return null;
  return state.votes[state.votes.length - 1];
}

function computeVoteTotals(state: GameState, registry: RoleLookup): Record<PlayerId, number> {
  const tally = currentVoteTally(state);
  if (!tally) return {};

  const totals: Record<PlayerId, number> = {};

  for (const [voterId, target] of Object.entries(tally.votes)) {
    if (!isAlive(state, voterId as PlayerId)) continue;
    if (target === "abstain") continue;

    let weight = 1;

    for (const effect of effectsOn(state, voterId as PlayerId)) {
      if (effect.kind === "voteWeight" && !isExpired(effect, state.turn)) {
        const payload = effect.payload as { weight: number } | null;
        if (payload && typeof payload.weight === "number") {
          weight = payload.weight;
        }
      }
    }

    totals[target as PlayerId] = (totals[target as PlayerId] || 0) + weight;
  }

  return totals;
}

function currentDay(state: GameState): number {
  return state.turn.day;
}

function currentPhase(state: GameState): import("./phase").Phase {
  return state.turn.phase;
}

function isGameOver(state: GameState): boolean {
  return state.result !== null;
}

function result(state: GameState): GameResult | null {
  return state.result;
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`selectors.ts self-check failed: ${msg}`);
  };

  const mockRegistry: RoleLookup = {
    getTeam: (roleId: RoleId) => {
      if (roleId === "werewolf" || roleId === "wolfman") return "werewolf";
      if (roleId === "vampire") return "vampire";
      return "village";
    }
  };

  const idGen = { game: () => "g1", player: () => `p${Math.random()}`.replace(".", "") };
  
  const state: GameState = {
    version: 1,
    id: "g1" as GameId,
    config: {
      playerCount: 3,
      roleSet: [],
      timers: { day: 0, voting: 0, night: 0 },
      houseRules: {
        tieBehavior: "noLynch",
        bogeymanTakesOver: false,
        firstNightAllWolvesSeeEachOther: false,
        revealRoleOnDeath: true,
        allowModeratorKill: false,
        maxUndoDepth: 0
      }
    },
    rng: { seed: "", state: 0 },
    players: [
      { id: "p1", name: "Alice", seat: 0, alive: true, roleId: "villager", originalRoleId: "villager", knownBy: [], metadata: { pronouns: null, color: null, avatar: null, notes: null } },
      { id: "p2", name: "Bob", seat: 1, alive: false, roleId: "werewolf", originalRoleId: "werewolf", knownBy: [], metadata: { pronouns: null, color: null, avatar: null, notes: null } },
      { id: "p3", name: "Carol", seat: 2, alive: true, roleId: "seer", originalRoleId: "seer", knownBy: [], metadata: { pronouns: null, color: null, avatar: null, notes: null } }
    ],
    roleAssignment: null,
    turn: { day: 1, phase: "day", step: null, pending: [] },
    effects: [],
    votes: [],
    log: [],
    events: [],
    result: null,
    metadata: { name: "", createdAt: "", updatedAt: "", tags: null }
  };

  assert(livingPlayers(state).length === 2, `Should have 2 living players`);
  assert(deadPlayers(state).length === 1, `Should have 1 dead player`);
  assert(isAlive(state, "p1"), `p1 should be alive`);
  assert(!isAlive(state, "p2"), `p2 should be dead`);
  assert(getPlayer(state, "p3")?.name === "Carol", `p3 should be Carol`);
  assert(getPlayer(state, "invalid") === null, `Invalid player should return null`);

  assert(livingCount(state) === 2, `livingCount should be 2`);

  assert(teamOf(state.players[0], mockRegistry) === "village", `Alice should be village`);
  assert(teamOf(state.players[1], mockRegistry) === "werewolf", `Bob should be werewolf`);

  const [left, right] = neighborsOf(state, "p1");
  assert(left === "p3", `p1's left neighbor should be p3`);
  assert(right === "p2", `p1's right neighbor should be p2`);

  assert(hasEffect(state, "p1", "protect") === false, `Should not have protect effect`);

  assert(currentVoteTally(state) === null, `Should have no vote tally`);
  
  const stateWithVotes: GameState = {
    ...state,
    votes: [{
      day: 1,
      round: 1,
      votes: { "p1": "p3", "p3": "p1" }
    }]
  };

  assert(currentVoteTally(stateWithVotes)?.day === 1, `Should have vote tally for day 1`);

  assert(currentDay(state) === 1, `Should be day 1`);
  assert(currentPhase(state) === "day", `Should be in day phase`);
  assert(!isGameOver(state), `Game should not be over`);

  const result1 = result(state);
  assert(result1 === null, `Result should be null`);

  const stateWithResult: GameState = {
    ...state,
    result: { winners: ["village"], individualWinners: ["p1", "p3"], reason: "All werewolves dead" }
  };

  assert(isGameOver(stateWithResult), `Game should be over with result`);

  const call1 = computeVoteTotals(stateWithVotes, mockRegistry);
  const call2 = computeVoteTotals(stateWithVotes, mockRegistry);
  assert(JSON.stringify(call1) === JSON.stringify(call2), `Selectors should be pure (same result on same state)`);
}

export type { RoleLookup };
export { getPlayer, isAlive, livingPlayers, deadPlayers, playersByRole, livingCount };
export { teamOf, livingForTeam, livingWerewolves };
export { seatOf, neighborsOf };
export { effectsOn, activeEffects, hasEffect };
export { currentVoteTally, computeVoteTotals };
export { currentDay, currentPhase, isGameOver, result };
export { __selfCheck };
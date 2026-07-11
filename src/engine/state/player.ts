import type { PlayerId } from "@/infra/ids";
import type { RoleId } from "./role";
import type { PlayerMetadata } from "./metadata";
import { EngineError } from "@/infra/logger";

type SeatIndex = number;

interface Player {
  id: PlayerId;
  name: string;
  seat: SeatIndex;
  alive: boolean;
  roleId: RoleId;
  originalRoleId: RoleId;
  knownBy: PlayerId[];
  metadata: PlayerMetadata;
}

interface PlayerSeed {
  name: string;
  seat: SeatIndex;
  metadata?: PlayerMetadata;
}

function createPlayer(id: PlayerId, seed: PlayerSeed, roleId: RoleId): Player {
  if (!seed.name || typeof seed.name !== "string") {
    throw new EngineError("INVALID_SEED", "PlayerSeed must have a valid name");
  }
  if (typeof seed.seat !== "number" || seed.seat < 0) {
    throw new EngineError("INVALID_SEED", "PlayerSeed must have a valid seat index");
  }
  if (!roleId || typeof roleId !== "string") {
    throw new EngineError("INVALID_ROLE", "RoleId must be a non-empty string");
  }

  return {
    id,
    name: seed.name,
    seat: seed.seat,
    alive: true,
    roleId,
    originalRoleId: roleId,
    knownBy: [],
    metadata: seed.metadata || { pronouns: null, color: null, avatar: null, notes: null }
  };
}

function seatOf(state: { players: Player[] }, id: PlayerId): SeatIndex | null {
  const player = state.players.find(p => p.id === id);
  return player ? player.seat : null;
}

function neighbors(state: { players: Player[] }, seat: SeatIndex): [PlayerId | null, PlayerId | null] {
  const n = state.players.length;
  if (n < 2) return [null, null];

  const left = state.players.find(p => p.seat === (seat - 1 + n) % n)?.id ?? null;
  const right = state.players.find(p => p.seat === (seat + 1) % n)?.id ?? null;
  return [left, right];
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`player.ts self-check failed: ${msg}`);
  };

  const players: Player[] = [
    createPlayer("p1", { name: "Alice", seat: 0 }, "villager"),
    createPlayer("p2", { name: "Bob", seat: 1 }, "werewolf"),
    createPlayer("p3", { name: "Carol", seat: 2 }, "seer"),
    createPlayer("p4", { name: "Dave", seat: 3 }, "villager"),
    createPlayer("p5", { name: "Eve", seat: 4 }, "villager"),
    createPlayer("p6", { name: "Frank", seat: 5 }, "villager")
  ];

  const state = { players };

  assert(players[0].originalRoleId === players[0].roleId, `originalRoleId should equal roleId at creation`);
  assert(players[0].alive === true, `Player should be alive at creation`);
  assert(players[0].knownBy.length === 0, `knownBy should be empty at creation`);

  const [left, right] = neighbors(state, 0);
  assert(left === "p6", `Left neighbor of seat 0 should be p6`);
  assert(right === "p2", `Right neighbor of seat 0 should be p2`);

  assert(seatOf(state, "p3") === 2, `seatOf should return 2 for p3`);
  assert(seatOf(state, "invalid") === null, `seatOf should return null for unknown id`);

  const smallState = { players: [players[0]] };
  const [smallLeft, smallRight] = neighbors(smallState, 0);
  assert(smallLeft === null && smallRight === null, `neighbors should return [null, null] for N=1`);
}

export type { SeatIndex, Player, PlayerSeed };
export { createPlayer, seatOf, neighbors, __selfCheck };
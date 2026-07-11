import type { GameId, PlayerId } from "@/infra/ids";
import type { GameConfig, RngState } from "@/infra/config";
import type { Player, PlayerSeed } from "./player";
import type { RoleId } from "./role";
import type { Phase } from "./phase";
import type { Turn } from "./turn";
import type { Effect } from "./effects";
import type { VoteTally } from "./votes";
import type { GameMetadata } from "./metadata";
import type { GameEvent } from "@/engine/events/types";
import { createPlayer } from "./player";
import { INITIAL_TURN } from "./turn";
import { createGameMetadata } from "./metadata";
import { EngineError } from "@/infra/logger";
import { IdGenerator } from "@/infra/ids";
import { Rng } from "@/infra/rng";

interface GameResult {
  winners: string[];
  individualWinners: PlayerId[];
  reason: string;
}

interface GameLogEntry {
  id: string;
  at: { day: number; phase: Phase };
  message: string;
  audience: PlayerId[] | "moderator" | "all";
}

interface GameState {
  version: number;
  id: GameId;
  config: GameConfig;
  rng: RngState;
  players: Player[];
  roleAssignment: RoleId[] | null;
  turn: Turn;
  effects: Effect[];
  votes: VoteTally[];
  log: GameLogEntry[];
  events: GameEvent[];
  result: GameResult | null;
  metadata: GameMetadata;
}

const CURRENT_SCHEMA_VERSION = 1;

function createGame(input: {
  id: GameId;
  config: GameConfig;
  rng: RngState;
  players: PlayerSeed[];
  metadata?: Partial<GameMetadata>;
}): GameState {
  if (!input.id || typeof input.id !== "string") {
    throw new EngineError("INVALID_GAME_ID", "GameId must be a non-empty string");
  }
  if (!input.config || typeof input.config !== "object") {
    throw new EngineError("INVALID_CONFIG", "GameConfig must be an object");
  }
  if (!input.rng || typeof input.rng !== "object") {
    throw new EngineError("INVALID_RNG", "RngState must be an object");
  }
  if (!Array.isArray(input.players) || input.players.length === 0) {
    throw new EngineError("INVALID_PLAYERS", "Players must be a non-empty array");
  }

  const idGen = new IdGenerator();
  const players: Player[] = input.players.map((seed, i) => {
    return createPlayer(idGen.player(), seed, "placeholder");
  });

  const baseMetadata = createGameMetadata(input.metadata?.name || "Untitled", input.metadata?.createdAt);
  const metadata: GameMetadata = {
    name: baseMetadata.name,
    createdAt: baseMetadata.createdAt,
    updatedAt: baseMetadata.updatedAt,
    tags: input.metadata?.tags ?? null
  };

  return {
    version: CURRENT_SCHEMA_VERSION,
    id: input.id,
    config: input.config,
    rng: input.rng,
    players,
    roleAssignment: null,
    turn: { ...INITIAL_TURN },
    effects: [],
    votes: [],
    log: [],
    events: [],
    result: null,
    metadata
  };
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`gameState.ts self-check failed: ${msg}`);
  };

  const idGen = new IdGenerator();
  const rng = new Rng("test-seed");

  const game = createGame({
    id: idGen.game(),
    config: {
      playerCount: 5,
      roleSet: ["werewolf", "werewolf", "villager", "villager", "seer"],
      seed: "test-seed",
      timers: { day: 300, voting: 120, night: 60 },
      houseRules: {
        tieBehavior: "noLynch",
        bogeymanTakesOver: false,
        firstNightAllWolvesSeeEachOther: true,
        revealRoleOnDeath: true,
        allowModeratorKill: true,
        maxUndoDepth: 50
      }
    },
    rng: rng.getState(),
    players: [
      { name: "Alice", seat: 0 },
      { name: "Bob", seat: 1 },
      { name: "Carol", seat: 2 },
      { name: "Dave", seat: 3 },
      { name: "Eve", seat: 4 }
    ],
    metadata: { name: "Test Game" }
  });

  assert(game.version === CURRENT_SCHEMA_VERSION, `version should be ${CURRENT_SCHEMA_VERSION}`);
  assert(game.turn.phase === "setup", `turn.phase should be "setup"`);
  assert(game.turn.day === 1, `turn.day should be 1`);
  assert(game.players.length === 5, `players.length should be 5`);
  assert(game.roleAssignment === null, `roleAssignment should be null`);
  assert(game.result === null, `result should be null`);
  assert(game.effects.length === 0, `effects should be empty array`);
  assert(game.votes.length === 0, `votes should be empty array`);
  assert(game.log.length === 0, `log should be empty array`);
  assert(game.events.length === 0, `events should be empty array`);

  const json = JSON.stringify(game);
  assert(!json.includes("undefined"), `JSON should not contain undefined`);
  assert(!json.includes("function"), `JSON should not contain functions`);

  const parsed = JSON.parse(json);
  assert(parsed.version === game.version, `Round-trip should preserve version`);
  assert(parsed.id === game.id, `Round-trip should preserve id`);
  assert(parsed.players.length === game.players.length, `Round-trip should preserve players`);
  assert(parsed.turn.phase === game.turn.phase, `Round-trip should preserve turn.phase`);
}

export type { GameResult, GameLogEntry, GameState };
export { CURRENT_SCHEMA_VERSION, createGame, __selfCheck };
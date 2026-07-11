# 01 — Engine State Layer Implementation Plan

> Focused implementation contract for `src/engine/state/` (10 files, all
> currently empty stubs). This plan is binding for Phase 0 of
> [`werewolf_engine.md`](./werewolf_engine.md); it does not restate that
> document, it scopes a concrete build order and per-file spec for the state
> slice only.
>
> **Status:** Planning. Anything unresolved here is listed in
> [§9 Open Decisions](#9-open-decisions) and must be settled before the file
> it touches is written.

---

## 1. Scope & References

**In scope:** the 10 files under `src/engine/state/`:

```
state/
├── gameState.ts   # GameState aggregate + createGame factory
├── player.ts      # Player, PlayerSeed, seat helpers
├── role.ts        # RoleId, RoleDefinition, AbilityId, PassiveId, priorities
├── team.ts        # Team type + team helpers
├── phase.ts       # Phase, StepId, transition table
├── turn.ts        # Turn, PendingAction
├── votes.ts       # VoteTally shape + factory
├── effects.ts     # Effect, EffectKind, Expiry, isExpired
├── metadata.ts    # PlayerMetadata, GameMetadata
└── selectors.ts   # pure read helpers (isAlive, teamOf, livingPlayers, ...)
```

**Authoritative sources (read before writing any file):**

- [`docs/werewolf_engine.md`](./werewolf_engine.md) §5 Module Map, §6 Domain
  Model, §7 Phase State Machine, §9 Effect System, §32 Type Contracts.
- [`docs/architecture.md`](./architecture.md) Domain Layer → Game State block.
- [`docs/werewolf_role.md`](./werewolf_role.md) for role/team enumeration.

**Out of scope:** `rules/`, `actions/`, `phases/`, `roles/registry.ts`,
`events/`, `validation/`, `history/`, `persistence/`, `infra/`, `controller/`,
`app/`. Those have their own tickets. State exports types they will import.

---

## 2. Layer Boundary

The state layer is the **data shape layer**. It owns types, factories, and
intrinsic predicates only. It contains **zero** rule logic, **zero** event
emission, **zero** I/O.

### 2.1 What state/ owns

- Type definitions for every entity in `werewolf_engine.md` §6.
- Factory functions that enforce shape invariants at creation
  (`createGame`, `createPlayer`, `createEffect`, empty `VoteTally`).
- **Intrinsic predicates**: pure functions that read only the entity they
  belong to (`effect.isExpired(effect, turn)`, `phase.canTransition(from, to)`).
- **Cross-entity selectors** in `selectors.ts` (`isAlive`, `teamOf`,
  `livingPlayers`, `livingWerewolves`, `voteTally`, ...).

### 2.2 What state/ imports (and does not define)

State depends on three infra types that land in Phase 0 alongside it. State
imports them; it does not redefine them.

| Type          | Defined in        | Used by            |
| ------------- | ----------------- | ------------------ |
| `GameId`      | `@/infra/ids`     | `gameState.ts`     |
| `PlayerId`    | `@/infra/ids`     | `player`, `turn`, `votes`, `effects`, `selectors` |
| `EffectId`    | `@/infra/ids`     | `effects.ts`       |
| `EventId`     | `@/infra/ids`     | re-exported for `events/types` (state does not use) |
| `RngState`    | `@/infra/rng`     | `gameState.ts`     |
| `GameConfig`  | `@/infra/config`  | `gameState.ts`     |
| `HouseRules`  | `@/infra/config`  | (reached via `GameConfig`) |

> **Sequencing note:** if `infra/` is not yet landed when state work begins,
> state files may temporarily declare `type GameId = string` etc. in a local
> `state/_primitives.ts` and swap to `@/infra/*` imports when infra lands.
> Prefer to land infra first; the fallback exists only to unblock parallel
> work. Do not duplicate infra types in the final state files.

### 2.3 What state/ never does

- No imports from `@/app`, `@/controller`, `@/engine/rules`,
  `@/engine/actions`, `@/engine/phases`, `@/engine/events`,
  `@/engine/roles/registry`, `@/history`, `@/persistence`.
- No `Math.random()`, no `Date.now()`, no `window`, no `localStorage`.
- No class instances. Everything is plain JSON-safe data.
- No registries or maps keyed by role id (those live in `roles/registry.ts`).
- No event emission. Factories return data; callers emit.

---

## 3. Conventions

### 3.1 Immutability

State is **immutable by convention**: every factory and every selector returns
a new object; nothing mutates its argument. There is no immutability helper
library and no `structuredClone` inside the state layer — that is the undo
engine's job (`history/snapshot.ts`). State updates use object/array spread.

If a shared update helper becomes necessary (e.g. `updatePlayer(state, id,
patch)`), add **one** to `selectors.ts` and use it everywhere. Do not scatter
inline patch logic. Do not add it preemptively.

### 3.2 IDs

All ids are opaque `string` aliases (`type PlayerId = string`), imported from
`@/infra/ids`. No branded types in v1 — they add friction at the UI boundary
without buying safety here since the engine is the only producer. Revisit if a
real mix-up bug appears.

### 3.3 Factories

Every non-trivial entity has a `create*` factory that fills defaults and
validates invariants cheaply (e.g. `createEffect` generates an `id` if
missing, stamps `appliedAt` from the current turn). Factories never throw on
game-logic violations (that is validation's job); they throw `EngineError`
only on programmer misuse (wrong shape). `EngineError` is defined in
`@/infra/logger` or a tiny `state/_error.ts` — decide in
[§9](#9-open-decisions).

### 3.4 Self-checks (ponytail)

Each non-trivial module exports a `__selfCheck()` function: a handful of
`assert`s over its own types/factories, runnable with no framework. A single
`pnpm selfcheck` script (added by Phase 0 tooling) imports and runs all of
them. Trivial type-only files (`team.ts`, `metadata.ts`) may skip this if they
have no runtime code; if they ship a factory, they ship a check.

### 3.5 Serialization

Every type defined here must round-trip through `JSON.parse(JSON.stringify(x))`
unchanged. No functions, no `undefined` (use `null`), no `Date` objects (use
ISO strings in `metadata.ts`). This is enforced by a serialization self-check
in `gameState.ts`.

### 3.6 No comments

Per repo convention, code files carry no comments except `ponytail:` markers
naming deliberate shortcuts and their upgrade path. Doc comments on public
exports are Phase 5 hardening, not now.

---

## 4. Dependency Graph & Build Order

```
team ──┐
       ├──▶ role ──┐
phase ─┤           ├──▶ player ──┐
       │           │             │
metadata ──────────┘             │
       │                         ├──▶ gameState ──▶ selectors
       ├──▶ effects ──┐          │
       │              ├──▶ turn ─┘
       └──▶ votes ────┘
```

**Build order (each row ships before the next):**

| Step | File           | Why this order                                                   |
| ---- | -------------- | ---------------------------------------------------------------- |
| 1    | `team.ts`      | Leaf. No state deps. Defines `Team` consumed by `role`.          |
| 2    | `phase.ts`     | Leaf. Defines `Phase`, `StepId`, transition table.              |
| 3    | `metadata.ts`  | Leaf. Defines display-only metadata. No game-logic deps.         |
| 4    | `role.ts`      | Depends on `team`. Defines the type contract `roles/registry`   |
|      |                | will fill.                                                       |
| 5    | `player.ts`    | Depends on `role`, `metadata`. Core entity.                     |
| 6    | `effects.ts`   | Depends on `phase` (for `appliedAt`), `infra/ids`.              |
| 7    | `turn.ts`      | Depends on `phase`, `role` (for `AbilityId` in `PendingAction`).|
| 8    | `votes.ts`     | Depends on `infra/ids`. Minimal.                                |
| 9    | `gameState.ts` | Aggregate. Depends on all above + `infra/config`, `infra/rng`.   |
| 10   | `selectors.ts` | Cross-cutting reads. Depends on everything. Last.               |

Rows 1–3 are independent and may be built in parallel. Rows 4–8 are
sequential only where the table shows a dep; otherwise parallelizable.
Row 9 blocks row 10.

---

## 5. Per-File Specification

Each spec lists: **exports**, **deps**, **key decisions**, **self-check**.

### 5.1 `team.ts`

**Exports**

```ts
type Team = "village" | "werewolf" | "vampire" | "cult" | "neutral" | "special";
const TEAMS: readonly Team[];
function isTeam(value: unknown): value is Team;
```

**Deps:** none.

**Key decisions**

- `Team` is a string union, not an enum, for debuggability and JSON safety
  (master plan §32).
- `TEAMS` is a frozen tuple for iteration (used by win-condition tests later).
- No win-condition logic here — that is `rules/winConditions.ts`. `team.ts`
  is just the type and its guard.

**Self-check:** assert `isTeam` accepts all six members and rejects
`"tanner"` / `null`.

---

### 5.2 `phase.ts`

**Exports**

```ts
type Phase =
  | "setup" | "roleReveal" | "firstNight" | "night" | "dawn"
  | "day" | "voting" | "execution" | "gameOver";

type StepId = string; // opaque sub-step id; concrete values defined in phases/

const PHASE_ORDER: readonly Phase[];

interface TransitionRule { from: Phase; to: Phase; }
const TRANSITIONS: readonly TransitionRule[];

function canTransition(from: Phase, to: Phase): boolean;
function isTerminal(phase: Phase): boolean; // true only for "gameOver"
```

**Deps:** none.

**Key decisions**

- Transition table mirrors `werewolf_engine.md` §7 exactly. `canTransition`
  is a pure lookup against `TRANSITIONS`. Phase validation (e.g. "cannot skip
  `firstNight` on day 1") that depends on `turn.day` lives in
  `validation/phase.ts`, not here — `phase.ts` only knows graph adjacency.
- `StepId` is an opaque string alias here. The `phases/` layer assigns
  concrete values (`"wolvesAct"`, `"seerAct"`, ...). State only carries it.
- `PHASE_ORDER` is provided for the UI and for sanity assertions; it is not
  used to enforce linearity (the transition graph is not strictly linear).

**Self-check:** assert every phase has at least one outgoing transition except
`gameOver`; assert `canTransition("night","day") === false` (must pass dawn).

---

### 5.3 `metadata.ts`

**Exports**

```ts
interface PlayerMetadata {
  pronouns?: string | null;
  color?: string | null;      // avatar color, hex
  avatar?: string | null;     // emoji or image url
  notes?: string | null;      // moderator private notes
}

interface GameMetadata {
  name: string;
  createdAt: string;          // ISO 8601
  updatedAt: string;          // ISO 8601
  tags?: string[];
}

function createGameMetadata(name: string): GameMetadata;
```

**Deps:** none (timestamps are passed in by the controller; the factory takes
an optional `now` ISO string to stay pure and testable — default to a value
injected by the caller, never `Date.now()` inside the engine).

**Key decisions**

- All optional fields default to `null`, never `undefined`, for serialization
  stability (§3.5).
- `createdAt` / `updatedAt` are strings, not `Date` objects. The controller
  supplies `new Date().toISOString()`; the engine never reads the clock.
- `GameConfig` and `HouseRules` are **not** defined here — they live in
  `@/infra/config`. `gameState.ts` imports them.

**Self-check:** assert `createGameMetadata("x")` produces JSON-safe output with
no `undefined` values; assert round-trip equality.

---

### 5.4 `role.ts`

**Exports**

```ts
type RoleId = string;
type AbilityId = string;
type PassiveId = string;
type WinConditionId = string;

type ResolutionPriority = number;

interface RoleFlags {
  isWerewolfLike?: boolean;
  isInvestigative?: boolean;
  hasNightAction?: boolean;   // used by Bogeyman win condition
  setupOnly?: boolean;
  readsAsWerewolf?: boolean;  // Lycan
  readsAsVillager?: boolean;  // Wolf Man
}

interface RoleDefinition {
  id: RoleId;
  name: string;
  team: Team;
  description: string;
  winCondition: WinConditionId;
  abilities: AbilityId[];
  passives: PassiveId[];
  priority: ResolutionPriority;
  flags: RoleFlags;
  setupOnly?: boolean;
}
```

**Deps:** `./team` for `Team`.

**Key decisions**

- This file defines the **type** only. The actual role catalog (one entry per
  role in `werewolf_role.md`) lives in `engine/roles/catalog/*` and is
  registered in `engine/roles/registry.ts`. State must not import the
  registry — that would invert the dependency.
- `RoleFlags` is intentionally all-optional so newly added roles don't have to
  touch the type. Defaults are applied by the registry, not here.
- Priority bands (0, 10, 20, ... 90 from master plan §12.2) are documented in
  the registry, not enforced here. `ResolutionPriority` is just `number`.
- `setupOnly` appears both as a flag and as a top-level field for
  convenience; the registry sets both consistently. Decide whether to
  collapse to one in [§9](#9-open-decisions).

**Self-check:** assert a hand-built `RoleDefinition` round-trips through JSON;
assert `flags` defaults to an empty object when omitted by the registry
(checked via a local `withDefaults` helper if we ship one — see §9).

---

### 5.5 `player.ts`

**Exports**

```ts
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

function createPlayer(id: PlayerId, seed: PlayerSeed, roleId: RoleId): Player;
function seatOf(state: { players: Player[] }, id: PlayerId): SeatIndex | null;
function neighbors(state: { players: Player[] }, seat: SeatIndex): [PlayerId | null, PlayerId | null];
```

**Deps:** `@/infra/ids` for `PlayerId`; `./role` for `RoleId`;
`./metadata` for `PlayerMetadata`.

**Key decisions**

- `roleId` is mutable across a game (Doppelgänger, Cursed, Drunk, infection,
  cult/vampire conversion). `originalRoleId` is immutable for record-keeping
  and undo attribution. Factories set both equal at creation.
- `knownBy` is the engine's only information-state. The UI is responsible for
  hiding what the moderator has not revealed. Default `[]`.
- Seats are circular: `neighbors` wraps with `(seat ± 1 + N) % N`. Returns
  `null` for a side when fewer than 2 players exist (edge case in tests).
- `seatOf` and `neighbors` live here rather than in `selectors.ts` because
  they are intrinsic to the seat model and do not read the rest of state.
  Selectors may re-export them for convenience.

**Self-check:** assert `neighbors` wraps circularly for N=6; assert `seatOf`
returns `null` for an unknown id; assert `createPlayer` sets `originalRoleId
=== roleId`.

---

### 5.6 `effects.ts`

**Exports**

```ts
type EffectKind =
  | "protect" | "silence" | "skipDay" | "poison" | "heal"
  | "infect" | "convertCult" | "convertVampire"
  | "diseased" | "enraged" | "markedForDeath" | "blessed"
  | "voteWeight" | "cannotVote" | "mustVote"
  | "revealAura" | "investigationResult";

type Expiry =
  | { at: "nextDawn" }
  | { at: "nextNight" }
  | { at: "nextDay" }
  | { uses: number }
  | { never: true };

interface Effect {
  id: EffectId;
  kind: EffectKind;
  source: PlayerId | null;
  target: PlayerId;
  appliedAt: { day: number; phase: Phase };
  expiresAt: Expiry;
  payload?: unknown; // JSON-safe, kind-specific
}

function createEffect(input: Omit<Effect, "id"> & { id?: EffectId }): Effect;
function isExpired(effect: Effect, now: { day: number; phase: Phase }): boolean;
function isConversion(kind: EffectKind): boolean;
```

**Deps:** `@/infra/ids` for `EffectId`; `./phase` for `Phase`.

**Key decisions**

- `EffectKind` is the closed union from master plan §9.1. Adding a kind is a
  deliberate schema bump — update this union, the applier in `rules/`, and
  the effect registry together. No open-ended string.
- `payload` is `unknown` at the state layer; `rules/` narrows it per kind.
  It must be JSON-safe (enforced by the gameState serialization self-check).
- `isExpired` encodes the `nextDawn` / `nextNight` / `nextDay` / `uses` /
  `never` rules. It compares `effect.appliedAt` against `now`. The exact
  boundary semantics (e.g. "nextDawn" expires *at* dawn, not *after*) is
  pinned in the self-check so there is no ambiguity later.
- `uses` decrements are **not** performed by `isExpired` — decrementing is a
  mutation that belongs to the rule resolver. `isExpired` returns `true` when
  `uses <= 0`. The resolver tracks remaining uses in `payload`.
- `isConversion` flags the kinds that permanently change `roleId`/team
  (`infect`, `convertCult`, `convertVampire`). Used by the death pipeline to
  schedule conversions after death resolution.

**Self-check:** assert `isExpired` for each `Expiry` variant at the boundary;
assert `createEffect` stamps `appliedAt` and rejects a missing `target`.

---

### 5.7 `turn.ts`

**Exports**

```ts
interface PendingAction {
  actorId: PlayerId;
  ability: AbilityId;
  targetIds: PlayerId[];
  priority: ResolutionPriority;
  receivedAt: { day: number; phase: Phase };
}

interface Turn {
  day: number;            // 1-based
  phase: Phase;
  step: StepId | null;
  pending: PendingAction[];
}
```

**Deps:** `@/infra/ids` for `PlayerId`; `./phase` for `Phase`, `StepId`;
`./role` for `AbilityId`, `ResolutionPriority`.

**Key decisions**

- `Turn` is the sub-state the phase manager mutates. `pending` is the queue
  of night actions awaiting resolution; the night pipeline consumes it in
  priority order.
- No factory here beyond an `initialTurn` constant `{ day: 1, phase: "setup",
  step: null, pending: [] }` — or, if we want a function, `createTurn()` in
  `gameState.ts`. Decide in [§9](#9-open-decisions); lean constant.
- `receivedAt` on `PendingAction` lets the resolver attribute effects to the
  correct night even if resolution is deferred. Pure data; no clock.

**Self-check:** assert `initialTurn.day === 1` and `phase === "setup"`; assert
`pending` defaults to an empty array (never `undefined`).

---

### 5.8 `votes.ts`

**Exports**

```ts
type VoteTarget = PlayerId | "abstain";

interface VoteTally {
  day: number;
  round: number;                                  // 1-based; 2 for Troublemaker
  votes: Record<PlayerId, VoteTarget>;            // voter → target
}
```

**Deps:** `@/infra/ids` for `PlayerId`.

**Key decisions**

- The **tally computation** (counting weighted votes, applying Mayor's 2x,
  resolving ties) is a **selector**, not a method on `VoteTally`. It lives in
  `selectors.ts` as `computeVoteTally(state, day, round)`. `votes.ts` is the
  raw storage shape only. This keeps the tally always-derivable and never out
  of sync, per master plan §6.5.
- `round` supports the Troublemaker double-elimination (master plan §15.3).
  Default `1`.
- `votes` is a `Record`, so lookups are O(1). Missing voter = hasn't voted.

**Self-check:** assert a `VoteTally` with no votes serializes to
`{ votes: {} }`; assert `round` defaults to `1` when constructed via the
helper in `gameState.ts`.

---

### 5.9 `gameState.ts`

**Exports**

```ts
interface GameResult {
  winners: Team[];
  individualWinners: PlayerId[];
  reason: string;
}

interface GameState {
  version: number;                 // schema version
  id: GameId;
  config: GameConfig;              // from @/infra/config
  rng: RngState;                   // from @/infra/rng
  players: Player[];
  roleAssignment: RoleId[] | null; // pending until roleReveal
  turn: Turn;
  effects: Effect[];
  votes: VoteTally[];
  log: GameLogEntry[];
  events: GameEvent[];             // import type from @/engine/events/types
  result: GameResult | null;
  metadata: GameMetadata;
}

interface GameLogEntry {
  id: string;
  at: { day: number; phase: Phase };
  message: string;
  audience: PlayerId[] | "moderator" | "all";
}

function createGame(input: {
  id: GameId;
  config: GameConfig;
  rng: RngState;
  players: PlayerSeed[];
  metadata?: Partial<GameMetadata>;
}): GameState;

const CURRENT_SCHEMA_VERSION: number;
```

**Deps:** everything in `state/` plus `@/infra/ids`, `@/infra/config`,
`@/infra/rng`. `GameEvent` is imported as a **type only** from
`@/engine/events/types` — state stores events but does not construct them.

**Key decisions**

- `createGame` is the **only** entry point for a new game. It seeds
  `roleAssignment: null` (assigned later by the `assignRoles` action),
  `turn: initialTurn`, empty `effects`/`votes`/`log`/`events`, and
  `result: null`. It does **not** shuffle roles — that is an action handled by
  `rules/setupRules.ts` using the injected rng.
- `version` is `CURRENT_SCHEMA_VERSION` (start at `1`). Bumped on
  incompatible schema changes; migrations live in `persistence/migration.ts`.
- `GameLogEntry` is defined here, not in `events/`, because it is the
  moderator-facing narrative log (master plan §25), distinct from the raw
  `GameEvent` stream. `events/types.ts` owns `GameEvent`; this file owns
  `GameLogEntry`.
- `events: GameEvent[]` is imported by type only to avoid a runtime import
  cycle (`events/generator.ts` will import state selectors). If a cycle
  appears, define `GameEvent` in `state/` and have `events/types.ts` re-export
  — decide only if the cycle materializes (ponytail: don't pre-solve).
- No deep clone helper here. The undo engine does the cloning.

**Self-check:** assert `createGame` produces a state where
`turn.phase === "setup"`, `players.length === input.players.length`,
`roleAssignment === null`, `result === null`; assert the full state
round-trips through `JSON.parse(JSON.stringify(...))` with no `undefined`
values and no function members.

---

### 5.10 `selectors.ts`

Pure, side-effect-free reads. No memoization (master plan §27). The UI adds
`useMemo` at its boundary.

**Exports** (initial set; extend as rules/UI demand):

```ts
// players
function getPlayer(state: GameState, id: PlayerId): Player | null;
function isAlive(state: GameState, id: PlayerId): boolean;
function livingPlayers(state: GameState): Player[];
function deadPlayers(state: GameState): Player[];
function playersByRole(state: GameState, roleId: RoleId): Player[];
function livingCount(state: GameState): number;

// teams (derived via a RoleRegistry lookup; state passes the registry in)
function teamOf(player: Player, registry: RoleRegistry): Team;
function livingForTeam(state: GameState, team: Team, registry: RoleRegistry): Player[];
function livingWerewolves(state: GameState, registry: RoleRegistry): Player[];

// seats
function seatOf(state: GameState, id: PlayerId): SeatIndex | null;     // re-export from player
function neighborsOf(state: GameState, id: PlayerId): [PlayerId | null, PlayerId | null];

// effects
function effectsOn(state: GameState, targetId: PlayerId): Effect[];
function activeEffects(state: GameState, now: { day: number; phase: Phase }): Effect[];
function hasEffect(state: GameState, targetId: PlayerId, kind: EffectKind): boolean;

// votes
function currentVoteTally(state: GameState): VoteTally | null;
function computeVoteTotals(state: GameState, registry: RoleRegistry): Record<PlayerId, number>;

// turn / phase
function currentDay(state: GameState): number;
function currentPhase(state: GameState): Phase;
function isGameOver(state: GameState): boolean;

// win
function result(state: GameState): GameResult | null;
```

**Deps:** all `state/*` files; `RoleRegistry` is imported as a **type** from
`@/engine/roles/registry` (the registry instance is passed in by the caller —
selectors stay pure and registry-agnostic at runtime).

**Key decisions**

- `RoleRegistry` is passed as an argument, not imported as a singleton, so
  selectors remain pure and testable with a fake registry. This avoids a
  runtime dependency from `state/` → `roles/registry.ts` (which would violate
  §2.3). The type import is allowed; the value import is not.
- `teamOf` takes a `Player` and a registry, not the whole state, so it is
  reusable in tests that build a single player.
- `computeVoteTotals` applies `voteWeight` effects and Mayor's 2x by querying
  `effectsOn` for `voteWeight` kinds. Tie resolution is **not** done here —
  it is a rule (`rules/votingRules.ts`) because it depends on `HouseRules`.
- `activeEffects` filters by `isExpired` against `state.turn`. Cheap O(n);
  fine for ≤30 players.
- Selectors never return `undefined`; missing → `null` or empty array.

**Self-check:** against a hand-built fixture state, assert `livingPlayers`
excludes the dead, `teamOf` returns the registry team, and
`computeVoteTotals` doubles the Mayor's vote.

---

## 6. Selectors Catalog (Summary)

| Category   | Selector                                    | Notes                                   |
| ---------- | ------------------------------------------- | --------------------------------------- |
| players    | `getPlayer`, `isAlive`, `livingPlayers`     | core reads                              |
| players    | `deadPlayers`, `playersByRole`, `livingCount`| convenience                             |
| teams      | `teamOf`, `livingForTeam`, `livingWerewolves`| need `RoleRegistry` arg                 |
| seats      | `seatOf`, `neighborsOf`                     | re-uses `player.teams`                  |
| effects    | `effectsOn`, `activeEffects`, `hasEffect`   | `activeEffects` filters by `isExpired`  |
| votes      | `currentVoteTally`, `computeVoteTotals`     | no tie resolution (rule concern)        |
| turn       | `currentDay`, `currentPhase`, `isGameOver`  | thin wrappers                           |
| win        | `result`                                    | reads `state.result`                    |

Add selectors only when a consumer needs them. No speculative reads.

---

## 7. Exit Criteria (Phase 0 — State slice)

This slice is done when **all** of the following hold:

1. All 10 files implement their spec above; `pnpm tsc --noEmit` is clean.
2. Every factory and intrinsic predicate has a `__selfCheck` that passes via
   `pnpm selfcheck` (script added by Phase 0 tooling; if absent, a plain
   `tsx`/`node --test` runner over a `selfcheck.ts` entry point is
   acceptable — ponytail: smallest thing that runs the asserts).
3. `createGame` produces a state that round-trips through
   `JSON.parse(JSON.stringify(...))` with no `undefined`, no functions, no
   `Date` objects. Verified by the `gameState.__selfCheck`.
4. `canTransition` rejects every forbidden transition in master plan §7
   ("forbidden transitions" list).
5. `isExpired` returns the documented boundary result for each `Expiry`
   variant. Verified by `effects.__selfCheck`.
6. No file in `state/` imports from `@/app`, `@/controller`, `@/engine/rules`,
   `@/engine/actions`, `@/engine/phases`, `@/engine/events/generator`,
   `@/engine/roles/registry` (value), `@/history`, or `@/persistence`.
   Enforced by a grep in the selfcheck script.
7. Selectors are pure: calling any selector twice on the same state returns
   equal results and does not mutate the state. Verified by a property-style
   assertion in `selectors.__selfCheck`.

The broader Phase 0 exit (rng round-trips, etc.) is owned by the infra slice,
not this plan.

---

## 8. Out of Scope / Deferred

Explicitly **not** in this plan:

- Role catalog entries (one file per role in `werewolf_role.md`) —
  `engine/roles/catalog/*`.
- Role/ability/passive registries — `engine/roles/registry.ts`.
- Effect appliers (how each `EffectKind` alters resolution) —
  `engine/rules/`.
- Action types and the reducer — `engine/actions/`, `engine/reducer.ts`.
- Phase transition *logic* (what happens on entering a phase) —
  `engine/phases/`.
- Event construction — `engine/events/generator.ts`. State only stores
  events; it does not create them.
- Validation — `engine/validation/`.
- Undo/redo stacks — `history/undoEngine.ts`.
- Serialization/migrations — `persistence/`.
- UI — `app/`, `controller/`.

---

## 9. Open Decisions

Must be resolved before the named file is written:

1. **`EngineError` location.** Define in `@/infra/logger`, or a tiny
   `state/_error.ts`? Lean: `@/infra/logger` (single error type for the whole
   engine). Blocks: `effects.ts`, `gameState.ts` factories.
2. **`setupOnly` duplication.** `RoleFlags.setupOnly` and
   `RoleDefinition.setupOnly` both exist. Collapse to one (prefer the
   top-level field; drop the flag). Blocks: `role.ts`.
3. **`initialTurn` vs `createTurn()`.** A constant is enough since there are
   no parameters. Lean: constant in `turn.ts`, re-exported from
   `gameState.ts`. Blocks: `turn.ts`, `gameState.ts`.
4. **`GameEvent` ownership.** Defined in `engine/events/types.ts` (current
   module map) or in `state/` to avoid a type-only cycle? Lean: keep in
   `events/types.ts`; import as type in `gameState.ts`. Revisit only if a
   runtime cycle appears. Blocks: `gameState.ts`.
5. **`RoleRegistry` type source.** Selectors need it as a type. Define an
   interface in `engine/roles/registry.ts` and import as type, or define a
   minimal `RoleLookup` interface in `state/` that the registry implements?
   Lean: minimal `RoleLookup` interface in `selectors.ts` to keep state
   decoupled from the registry module. Blocks: `selectors.ts`.
6. **Test runner.** `package.json` has none yet. Phase 0 tooling must pick
   one (Node's built-in `node:test` + `tsx` is the ponytail choice; Vitest if
   the UI layer later wants component tests). Blocks: the `selfcheck`
   script and exit criterion #2.
7. **`knownBy` semantics.** Is it "who has been told this player's role"
   (master plan §6.1) or "who this player knows about"? The master plan says
   the former. Confirm and pin in `player.ts` doc. Blocks: `player.ts`
   (non-blocking — default to master plan reading).

---

_End of state layer plan._

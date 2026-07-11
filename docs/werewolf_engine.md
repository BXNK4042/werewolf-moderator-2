# Werewolf Engine — Master Plan

> Source of truth for building the engine described in
> [`architecture.md`](./architecture.md), driven by the role catalog in
> [`werewolf_role.md`](./werewolf_role.md).
>
> Status: **Planning**. Every section is a contract the implementation must
> satisfy. Anything not decided here is left to the implementing ticket.

---

## Table of Contents

1. [Vision & Goals](#1-vision--goals)
2. [Non-Goals](#2-non-goals)
3. [Tech Stack & Constraints](#3-tech-stack--constraints)
4. [Architecture Recap](#4-architecture-recap)
5. [Module Map](#5-module-map)
6. [Domain Model](#6-domain-model)
7. [Phase State Machine](#7-phase-state-machine)
8. [Action System](#8-action-system)
9. [Effect System](#9-effect-system)
10. [Event System](#10-event-system)
11. [Validation Engine](#11-validation-engine)
12. [Role System](#12-role-system)
13. [Role Catalog (Engine Mapping)](#13-role-catalog-engine-mapping)
14. [Night Resolution Pipeline](#14-night-resolution-pipeline)
15. [Day & Voting Rules](#15-day--voting-rules)
16. [Death & On-Death Triggers](#16-death--on-death-triggers)
17. [Win Conditions](#17-win-conditions)
18. [Undo / Redo Engine](#18-undo--redo-engine)
19. [Persistence Layer](#19-persistence-layer)
20. [Infrastructure Services](#20-infrastructure-services)
21. [Presentation & Controller Layer](#21-presentation--controller-layer)
22. [Seeded Randomness & Determinism](#22-seeded-randomness--determinism)
23. [House Rules & Configuration](#23-house-rules--configuration)
24. [Error Handling](#24-error-handling)
25. [Logging & Replay](#25-logging--replay)
26. [Testing Strategy](#26-testing-strategy)
27. [Performance & Scale](#27-performance--scale)
28. [Accessibility & UX Contracts](#28-accessibility--ux-contracts)
29. [Security Considerations](#29-security-considerations)
30. [Build Phases / Roadmap](#30-build-phases--roadmap)
31. [File & Directory Layout](#31-file--directory-layout)
32. [Type Contracts (Reference)](#32-type-contracts-reference)
33. [Worked Examples](#33-worked-examples)
34. [Open Questions](#34-open-questions)
35. [Glossary](#35-glossary)

---

## 1. Vision & Goals

Build a **deterministic, single-source-of-truth Werewolf game engine** that can
run any game expressible in the role catalog, support full undo/redo, persist
and resume sessions, and render through a Next.js UI without the UI ever
touching game state directly.

**Primary goals**

- **Correctness first.** Every rule in `werewolf_role.md` is modeled, tested,
  and resolvable. The engine never silently drops an effect.
- **Deterministic replay.** Given the same seed, role assignment, and ordered
  action stream, the engine produces identical state. This is the backbone of
  undo/redo, replay, and testing.
- **Strict layering.** The `architecture.md` layer boundaries are enforced as
  code-level invariants: UI → Controller → Engine → History → Persistence. No
  layer skips upward or reaches sideways.
- **Undo/redo everywhere.** Every state mutation is recorded. The undo engine
  has no game logic; it only snapshots and restores.
- **Extensible roles.** New roles are added by registering data + handlers, not
  by editing core resolution loops.
- **Moderator-first UX.** The UI is a control surface for a human moderator
  (single-device), not a hidden-rules simulation. Information leaks are
  moderator decisions, not engine bugs.

**Secondary goals**

- Serialization stable enough to survive schema additions (versioned saves).
- Reasonable performance for up to ~30 players and ~60 role types.
- Zero runtime dependencies for the core engine (pure TypeScript). UI and
  infra may use libraries.

---

## 2. Non-Goals

To keep the first cut small, the following are explicitly **out of scope** until
a later phase re-opens them:

- Multi-device / networked multiplayer. This is a **pass-and-play / single
  moderator** app in v1.
- AI players or bot moderators.
- Voice, video, or chat transport.
- Server-side authority. v1 runs entirely client-side; the engine is a library.
- Custom role authoring UI. Roles are data + code, added by developers.
- Internationalization of rule text in v1 (UI strings only).
- Official ranked matchmaking or accounts.

Anything in this list may become a goal later; until then we do not build
scaffolding for it.

---

## 3. Tech Stack & Constraints

| Concern        | Choice                                       | Rationale                                   |
| -------------- | -------------------------------------------- | ------------------------------------------- |
| Language       | TypeScript (strict)                          | Matches existing Next.js setup; type safety |
| Runtime        | Browser (client)                             | Pass-and-play moderator device              |
| Framework      | Next.js 16 (App Router) + React 19           | Existing repo                               |
| Styling        | Tailwind CSS v4                              | Existing repo                               |
| State (UI)     | React state + engine snapshots               | Engine owns truth; UI holds a view          |
| Persistence    | `localStorage` (v1), export/import JSON      | No backend                                  |
| Random         | Custom seeded PRNG (`mulberry32` or similar)  | Determinism                                 |
| Testing        | Node test runner / Vitest, plain `assert`    | Minimal deps                                |

**Constraints**

- The engine package (`src/engine`) must be **pure**: no DOM, no `window`, no
  network, no `Date.now()` for game decisions. Time enters only as input.
- No global mutable state inside the engine. All state is threaded through.
- The engine is a **reducer**: `(state, action) => { state, events }`.
- The engine never imports from `app/`. The app may import from the engine.

> **Note on Next.js 16**: Before writing UI code, read the relevant guide in
> `node_modules/next/dist/docs/` — this Next.js version has breaking changes
> from prior training data. The engine itself is framework-agnostic so this
> mostly affects the controller and presentation layers.

---

## 4. Architecture Recap

The layering from `architecture.md`, restated as a one-way dependency graph:

```
Presentation  ──▶  Application  ──▶  Domain  ──▶  History
 (UI)              (Controller)     (Engine)      (Undo/Redo)
                                        │
                                        └──▶  Persistence (optional)
                                        └──▶  Infrastructure (log, rng, ids, config)
```

**Invariants (enforced in review + tests)**

1. UI never imports engine internals; it imports controller types only.
2. Controller never mutates `GameState` directly; it calls engine functions.
3. Engine has no knowledge of UI or persistence format specifics.
4. Undo/Redo contains **zero** rule logic; it is a snapshot stack.
5. Persistence serializes state; it does not validate or transform rules.
6. Every mutation flows: `action → engine → new state → snapshot → persist`.

**Data flow (per action)**

```
UI action
  → Controller.dispatch(action)
  → Engine.process(state, action)
      → ValidationEngine.canPerform(state, action)
      → ActionProcessor.apply(state, action)
      → RuleEngine.resolve(state)        // re-derive derived state
      → EventGenerator.emit(...)         // produce events
      → return { state: newState, events }
  → History.record(prevState, newState)
  → Persistence.save(newState)            // optional, debounced
  → Controller returns newState + events
  → UI re-render
```

---

## 5. Module Map

Mirror of `architecture.md` translated to source modules. Each box becomes a
folder; each bullet becomes a file or exported function. This is the **target
shape**, not a request to scaffold all of it up front (see
[Roadmap](#30-build-phases--roadmap)).

```
src/
├── app/                          # Presentation layer (Next.js)
│   ├── layout.tsx
│   ├── page.tsx
│   └── (game)/                   # Game screens + panels
├── controller/
│   ├── gameController.ts         # Dispatches UI actions, runs undo/redo
│   ├── subscriptions.ts          # Event → UI notification bus
│   └── types.ts
├── engine/
│   ├── state/
│   │   ├── gameState.ts          # GameState shape + creators
│   │   ├── player.ts
│   │   ├── role.ts
│   │   ├── team.ts
│   │   ├── phase.ts
│   │   ├── turn.ts
│   │   ├── votes.ts
│   │   ├── effects.ts
│   │   ├── metadata.ts
│   │   └── selectors.ts          # Pure read helpers (isAlive, teamOf, ...)
│   ├── rules/
│   │   ├── setupRules.ts
│   │   ├── nightRules.ts
│   │   ├── dayRules.ts
│   │   ├── votingRules.ts
│   │   ├── deathRules.ts
│   │   ├── winConditions.ts
│   │   └── specialRules.ts       # Role-specific rule hooks
│   ├── actions/
│   │   ├── processor.ts          # apply(state, action) → state
│   │   ├── registry.ts           # action type → handler map
│   │   └── types.ts
│   ├── phases/
│   │   ├── phaseManager.ts       # transitions
│   │   ├── gameStart.ts
│   │   ├── firstNight.ts
│   │   ├── night.ts
│   │   ├── dawn.ts
│   │   ├── day.ts
│   │   ├── voting.ts
│   │   ├── execution.ts
│   │   └── gameEnd.ts
│   ├── roles/
│   │   ├── registry.ts           # role id → RoleDefinition
│   │   ├── definition.ts         # RoleDefinition type
│   │   ├── abilities/            # one file per ability family
│   │   └── catalog/              # one file per role in werewolf_role.md
│   ├── events/
│   │   ├── generator.ts
│   │   ├── types.ts
│   │   └── log.ts                # EventLog append-only store (in-memory)
│   ├── validation/
│   │   ├── engine.ts             # canPerform
│   │   ├── target.ts
│   │   ├── phase.ts
│   │   └── rules.ts
│   ├── reducer.ts                # top-level (state, action) => {state, events}
│   └── index.ts                  # public API
├── history/
│   ├── undoEngine.ts             # snapshot/redo stacks
│   └── snapshot.ts               # serialize/deserialize for snapshot
├── persistence/
│   ├── saveLoad.ts               # localStorage adapter
│   ├── serialize.ts              # versioned JSON
│   └── migration.ts              # old-version → new-version
├── infra/
│   ├── logger.ts
│   ├── config.ts                 # settings + house rules
│   ├── rng.ts                    # seeded PRNG
│   └── ids.ts
└── types/                        # shared cross-layer types (events, ids, etc.)
```

---

## 6. Domain Model

The `Werewolf Engine → Game State` block from `architecture.md` decomposes into
the entities below. All are **plain data** (no methods, no class hierarchy);
behavior lives in rule/role modules that operate on this data.

### 6.1 Player

```ts
type PlayerId = string; // opaque, from id generator
type SeatIndex = number; // 0-based circular position at the table

interface Player {
  id: PlayerId;
  name: string;
  seat: SeatIndex;
  alive: boolean;
  // The role the player is currently playing (may change mid-game:
  // Doppelgänger, Cursed, Wild Child, Drunk, Black Wolf infection, etc.).
  roleId: RoleId;
  // The role the player was assigned at setup, for record-keeping/undo.
  originalRoleId: RoleId;
  // Private flags the moderator needs to track but the player may not "know".
  knownBy: PlayerId[]; // who has been told this player's role
  metadata: PlayerMetadata; // display, pronouns, color, avatar, etc.
}
```

**Design notes**

- Seats are **circular**. Many roles (Big Bad Wolf, Insomniac, Thing) reference
  "adjacent neighbors". Adjacency = `(seat ± 1 + N) % N`.
- `roleId` is mutable. A player may change roles during a game. The engine
  never assumes a player's role equals their setup role.
- `knownBy` is the engine's only notion of information. The UI is responsible
  for hiding information the moderator has not revealed. This keeps the engine
  honest and the moderator in control.

### 6.2 Role

```ts
type RoleId = string; // e.g. "seer", "werewolf", "cupid"
type Team = "village" | "werewolf" | "vampire" | "cult" | "neutral" | "special";

interface RoleDefinition {
  id: RoleId;
  name: string;              // display name
  team: Team;                // starting team
  description: string;       // from werewolf_role.md
  winCondition: WinConditionId;
  abilities: AbilityId[];    // active night/day abilities
  passives: PassiveId[];     // passive effects (Lycan detection, etc.)
  priority: ResolutionPriority; // night action order
  flags: RoleFlags;          // isWerewolfLike, isInvestigative, etc.
  setupOnly?: boolean;       // Cupid, Doppelgänger choose on night 1 only
}
```

Role definitions are **registered at startup** in `roles/registry.ts`. Adding a
role never touches the resolution loop (see
[Role System](#12-role-system)).

### 6.3 Team

Teams are the unit of win conditions. The five game teams plus `special` (for
items and meta-roles like Cupid whose win is a side-condition):

| Team      | Examples                                  | Default win style                  |
| --------- | ----------------------------------------- | ---------------------------------- |
| village   | Villager, Seer, Bodyguard, Mason          | Eliminate all werewolves           |
| werewolf  | Werewolf, Big Bad Wolf, Minion, Sorcerer  | Outnumber/equal non-wolves         |
| vampire   | Vampire, Count                            | Outnumber all other living players |
| cult      | Cult Leader, Cult members                 | All living players are cult        |
| neutral   | Tanner, Hoodlum, Leprechaun, Sasquatch    | Per-role objective                 |
| special   | Cupid, Doppelgänger, Amulet of Protection | Triggers / items, not a win team   |

A player's **effective team** for win-condition evaluation is derived from
`roleId` (via registry) **plus** any active team-changing effect (Cursed turned,
Wild Child turned, Black Wolf infection, Doppelgänger copied, Drunk remembered,
Cult recruited, Count converted to Vampire).

### 6.4 Phase & Turn

```ts
type Phase =
  | "setup"
  | "roleReveal"
  | "firstNight"
  | "night"
  | "dawn"
  | "day"
  | "voting"
  | "execution"
  | "gameOver";

interface Turn {
  day: number;        // 1-based. Night 1 = day 1's night.
  phase: Phase;
  // Sub-step inside a phase (e.g. which role is currently acting at night).
  step: StepId | null;
  // Pending night-actions awaiting input, keyed by actor role priority.
  pending: PendingAction[];
}
```

### 6.5 Votes

```ts
interface VoteTally {
  day: number;
  round: number;            // supports Troublemaker double-elimination
  votes: Record<PlayerId, PlayerId | "abstain">; // voter → target
  // Weighted vote totals (Mayor = 2, etc.). Derived, not stored.
}
```

Votes are input; the **tally** is derived by a selector so it is never out of
sync with the raw votes.

### 6.6 Effects

Effects are the **only** mechanism by which one role changes another's fate.
All transient rule consequences (protected, silenced, infected, poisoned,
protected-from-night-kill, etc.) live here. See [Effect System](#9-effect-system).

```ts
interface Effect {
  id: EffectId;             // unique within state.effects
  kind: EffectKind;         // "protect" | "silence" | "poison" | ...
  source: PlayerId | null;  // who caused it (for attribution/logging)
  target: PlayerId;         // who it applies to
  appliedAt: { day: number; phase: Phase };
  expiresAt: Expiry;        // when the effect should be cleared
  payload?: unknown;        // kind-specific data
}
```

### 6.7 Game State (aggregate)

```ts
interface GameState {
  version: number;            // schema version for migrations
  id: GameId;
  config: GameConfig;         // settings + house rules
  rng: RngState;              // serializable PRNG state
  players: Player[];
  // Pending role-assignment until roleReveal phase consumes it.
  roleAssignment: RoleId[] | null;
  turn: Turn;
  effects: Effect[];
  votes: VoteTally[];
  log: GameLogEntry[];        // moderator-visible chronological log
  events: GameEvent[];        // raw event stream (append-only)
  result: GameResult | null;  // set when gameOver
  metadata: GameMetadata;     // createdAt, updatedAt, name, tags
}

type GameResult = {
  winners: Team[];            // team-level winners
  individualWinners: PlayerId[]; // neutral/special per-role winners
  reason: string;             // human-readable
};
```

The state is **immutable in practice**: every reducer returns a new object.
We use shallow copies + structural sharing; no deep clone of the whole tree per
action (see [Performance](#27-performance--scale)).

---

## 7. Phase State Machine

The `Phase Manager` block lists: Game Start, First Night, Night, Dawn, Day,
Voting, Execution, Game End. Transitions are strict.

```
            ┌──────────┐
            │  setup   │
            └────┬─────┘
                 │  createGame / assignRoles
                 ▼
            ┌───────────┐
            │ roleReveal│  (per-player, moderator-driven)
            └────┬──────┘
                 │
                 ▼
            ┌────────────┐
            │ firstNight │  (special setup roles: Cupid, Doppelgänger, ...)
            └────┬───────┘
                 │
          ┌──────▼───────┐
          │     night    │ ◀────────────┐
          └──────┬───────┘              │
                 │                      │
          ┌──────▼───────┐              │
          │     dawn     │  (resolve deaths, triggers) │
          └──────┬───────┘              │
                 │                      │
          ┌──────▼───────┐              │
          │     day      │              │
          └──────┬───────┘              │
                 │                      │
          ┌──────▼───────┐              │
          │   voting     │              │
          └──────┬───────┘              │
                 │                      │
          ┌──────▼───────┐              │
          │  execution   │              │
          └──────┬───────┘              │
                 │                      │
            win check ──────▶ gameOver │
                 │ no winner ───────────┘
                 ▼
               night (next day)
```

**Transition rules**

| From          | To            | Trigger                                   |
| ------------- | ------------- | ----------------------------------------- |
| setup         | roleReveal    | all players seated, roles assigned        |
| roleReveal    | firstNight    | moderator advances                        |
| firstNight    | night         | setup-only roles resolved                 |
| night         | dawn          | all pending night actions resolved        |
| dawn          | day           | deaths applied, on-death triggers run     |
| day           | voting        | moderator opens nominations               |
| voting        | execution     | voting closed, tally computed             |
| execution     | night \| gameOver | win check after execution             |
| dawn          | gameOver      | win check after night deaths              |
| any           | gameOver      | win condition detected                    |

**Forbidden transitions** (enforced by validation):

- night → day without passing dawn (deaths must resolve).
- voting → night without execution (even an "no lynch" outcome is an execution
  step that records the result).
- Skipping firstNight on day 1.

---

## 8. Action System

Actions are the only thing that changes state. The `Action Processor` block
decomposes into: Validate → Apply → Generate Events → Update State.

### 8.1 Action shape

```ts
type Action =
  | { type: "startGame"; config: GameConfig; players: PlayerSeed[] }
  | { type: "assignRoles"; assignment?: RoleId[] }   // optional override
  | { type: "advancePhase" }
  | { type: "nightAction"; actorId: PlayerId; ability: AbilityId; targetIds: PlayerId[] }
  | { type: "nominate"; nominatorId: PlayerId; targetId: PlayerId }
  | { type: "vote"; voterId: PlayerId; targetId: PlayerId | "abstain" }
  | { type: "closeVoting" }
  | { type: "revealRole"; playerId: PlayerId }       // moderator disclosure
  | { type: "markDead"; playerId: PlayerId; cause: DeathCause } // manual mod override
  | { type: "setHouseRule"; key: string; value: unknown };
```

### 8.2 Processor contract

```ts
interface ProcessResult {
  state: GameState;
  events: GameEvent[];     // emitted this step
  ok: boolean;
  errors?: ValidationError[];
}

function process(state: GameState, action: Action): ProcessResult;
```

Steps executed **in order** for every action:

1. **Validate** (`ValidationEngine.canPerform`). On failure, return `{ ok:
   false, errors }` with state unchanged. No partial application.
2. **Apply** (`ActionProcessor.apply`). Produces a draft `nextState`.
3. **Resolve** (`RuleEngine.resolve`). Re-derives dependent state, applies
   queued effects, recomputes derived flags.
4. **Generate events** (`EventGenerator`). Emits events describing what
   happened; appends to `state.events`.
5. **Win check** (`winConditions`). If a win condition is met, set `result`
   and transition to `gameOver`.
6. **Return** `{ state: nextState, events, ok: true }`.

### 8.3 Atomicity

A single `process` call is **atomic**: it either fully applies or does nothing.
There is no rollback inside `process`; rollback is the job of the Undo Engine
at the *action* granularity (one process = one undo step).

---

## 9. Effect System

Effects decouple "what a role does" from "how the engine resolves it". A
`protect` effect from a Bodyguard and a `protect` effect from a Priest are the
same kind — only the source differs.

### 9.1 Effect kinds

| Kind              | Meaning                                          | Example sources         |
| ----------------- | ------------------------------------------------ | ----------------------- |
| `protect`         | Prevent the next night kill on target            | Bodyguard, Priest       |
| `silence`         | Target may not speak next day                    | Spellcaster, Old Hag    |
| `skipDay`         | Target may not speak/vote/be nominated next day  | Old Hag                 |
| `poison`          | Target dies at next dawn                         | Witch (poison)          |
| `heal`            | Cancel a pending death on target                 | Witch (heal)            |
| `infect`          | Target becomes werewolf                          | Black Wolf              |
| `convertCult`     | Target joins Cult                                | Cult Leader             |
| `convertVampire`  | Target becomes Vampire                           | Count                   |
| `diseased`        | Werewolves cannot kill next night                | Diseased (on death)     |
| `enraged`         | Werewolves get two kills next night              | Wolf Cub (on death)     |
| `markedForDeath`  | Target dies at a specified time                  | Sasquatch awakening     |
| `blessed`         | Next night kill on target fails (one-shot)       | Priest                  |
| `voteWeight`      | Modify target's vote weight                      | Mayor (+1)              |
| `cannotVote`      | Target must abstain                              | Pacifist                |
| `mustVote`        | Target must vote                                 | Village Idiot           |
| `revealAura`      | Moderator-only flag, result of Aura Seer check   | Aura Seer               |
| `investigationResult` | Moderator-only, result of Seer/PI/Sorcerer  | Investigative roles     |

New effect kinds are added as needed; each must declare an **applier** (how it
alters resolution) and an **expiry rule** (when it clears).

### 9.2 Expiry

```ts
type Expiry =
  | { at: "nextDawn" }
  | { at: "nextNight" }
  | { at: "nextDay" }
  | { uses: number }       // one-shot protections, etc.
  | { never: true };       // permanent conversions
```

The `RuleEngine.resolve` step clears expired effects at the correct phase
boundary.

### 9.3 Effect stacking

- Multiple `protect` effects on the same target: first applicable one consumes.
- `poison` + `heal` on the same target in the same night: cancel.
- `infect` overrides a pending kill for that target that night (Black Wolf).
- Permanent conversions (`infect`, `convertCult`, `convertVampire`) replace the
  target's `roleId` and update `team` derivation; they never stack.

---

## 10. Event System

The `Event Generator` block emits events. Events are **facts about what
happened**, not commands. They drive the UI log, notifications, and replay.

```ts
type GameEvent =
  | { type: "playerDied"; playerId: PlayerId; cause: DeathCause; day: number; phase: Phase }
  | { type: "abilityUsed"; actorId: PlayerId; ability: AbilityId; targetIds: PlayerId[]; day: number }
  | { type: "voteCast"; voterId: PlayerId; targetId: PlayerId | "abstain"; day: number; round: number }
  | { type: "phaseChanged"; from: Phase; to: Phase; day: number }
  | { type: "gameEnded"; result: GameResult }
  | { type: "roleChanged"; playerId: PlayerId; from: RoleId; to: RoleId; reason: string }
  | { type: "effectApplied"; effect: Effect }
  | { type: "notification"; audience: Audience; message: string };
```

**Audience** (`PlayerId[] | "moderator" | "all"`) determines who may see the
event in the UI. The engine emits everything; the controller/UI filters by
audience based on the current moderator view.

Events are **append-only**. Nothing deletes from `state.events`. Undo does not
remove events; it appends a compensating marker so the log is a faithful
history (see [Undo](#18-undo--redo-engine)).

---

## 11. Validation Engine

`ValidationEngine.canPerform(state, action)` returns either `ok` or a list of
typed errors. It is **pure** and side-effect free.

### 11.1 Validation layers

- **Phase validation**: is the action legal in the current phase?
  (e.g. `vote` only in `voting`).
- **Target validation**: does the target exist, is it alive, is it selectable
  by this actor under this ability? (Self-target restrictions, adjacency for
  Thing/Insomniac, "must choose a werewolf target" for the pack).
- **Rule validation**: house rules + role rules (Pacifist can't vote, Village
  Idiot must vote, Cursed can only be "attacked" by werewolves, etc.).
- **Uniqueness**: one night action per ability per night unless the role says
  otherwise (Witch potions, Black Wolf one-shot).

### 11.2 Error model

```ts
interface ValidationError {
  code: string;            // stable machine code, e.g. "voter_already_voted"
  message: string;         // human-readable
  field?: string;          // which part of the action
}
```

Stable codes mean the UI can map errors to specific guidance without parsing
prose.

---

## 12. Role System

### 12.1 RoleDefinition contract

Every role in `werewolf_role.md` becomes a `RoleDefinition` plus zero or more
**ability handlers** and **passive handlers**. The resolution loop never
special-cases a role by id; it only invokes registered handlers.

```ts
interface AbilityHandler {
  ability: AbilityId;
  // What the UI should ask for when this ability is used.
  prompt: ActionPrompt;
  // Validate the chosen targets beyond generic target validation.
  validateTargets: (ctx, actor, targets) => ValidationError[];
  // Called during night resolution at this ability's priority.
  resolve: (ctx, action) => Effect[];  // returns effects to enqueue
}

interface PassiveHandler {
  passive: PassiveId;
  // Trigger point in the resolution pipeline.
  on: PassiveTrigger;   // "onInvestigated" | "onAdjacentWoke" | "onAssigned" ...
  apply: (ctx) => Effect[] | void;
}
```

### 12.2 Resolution priority

Night actions resolve in a fixed priority order. Lower number = earlier.

| Priority | Group                                | Examples                          |
| -------- | ------------------------------------ | --------------------------------- |
| 0        | Setup choices (first night only)     | Cupid, Doppelgänger, Wild Child   |
| 10       | Pre-night modifications              | Old Hag (skipDay), Spellcaster    |
| 20       | Protections                          | Bodyguard, Priest                 |
| 30       | Investigations                       | Seer, Aura Seer, P.I., Sorcerer   |
| 40       | Werewolf pack kill                   | Werewolf, Big Bad Wolf, etc.      |
| 50       | Independent kills                    | Chupacabra, Sasquatch, White Wolf |
| 60       | Witch potions                        | Witch (heal/poison)               |
| 70       | Conversions                          | Black Wolf, Cult Leader, Count    |
| 80       | Information-passive triggers         | Insomniac, Thing, Little Girl     |
| 90       | Post-night reconciliation            | Diseased/enraged flags for next   |

Roles with the same priority resolve in **seat order** for determinism.

### 12.3 Passive abilities

Passives do not consume an action slot. Examples:

- **Lycan**: appears as werewolf to investigations.
- **Mayor**: vote weight 2.
- **Pacifist**: cannot vote.
- **Village Idiot**: must vote.
- **Tough Guy**: delayed death.
- **Prince**: immune to lynch.
- **Mason**: knows other Masons.
- **Dream Wolf**: counts as werewolf, doesn't wake.
- **Fruit Brute**: loses kill ability if last wolf.
- **Lone Wolf**: personal win condition.
- **Tanner**: personal win condition.
- **Cursed / Wild Child / Doppelgänger / Drunk**: conditional role changes.

Passives register against a `PassiveTrigger` and are consulted by the relevant
rule module (voting rules consult `cannotVote`/`mustVote`/`voteWeight`;
investigation rules consult detection-appearance passives; etc.).

### 12.4 Cooldowns / one-shots

Some abilities are once-per-game (Witch potions, Black Wolf infection,
Troublemaker double-vote). Tracked as a `usage` record on state:

```ts
interface AbilityUsage {
  playerId: PlayerId;
  ability: AbilityId;
  usedAt: { day: number; phase: Phase };
}
```

---

## 13. Role Catalog (Engine Mapping)

Every role in `werewolf_role.md`, mapped to engine primitives. "Pri" =
resolution priority. "Abilities" are active night/day actions; "Passives" are
always-on or trigger-based.

### 13.1 Special (items / meta)

| Role                 | Pri | Abilities                          | Passives / Notes                                |
| -------------------- | --- | ---------------------------------- | ----------------------------------------------- |
| Amulet of Protection | —   | none (held item)                   | Holder cannot be killed; must pass each day else destroyed |
| Cupid                | 0   | `chooseLovers` (night 1)           | Lovers linked: one dies → other dies            |
| Doppelgänger        | 0   | `chooseTarget` (night 1)           | On target's death, copy their role              |

### 13.2 Village — Investigative

| Role          | Pri | Abilities                  | Passives / Notes                              |
| ------------- | --- | ------------------------- | --------------------------------------------- |
| Seer          | 30  | `investigate` (1 target)  | Reveals village/vampire/specific werewolf     |
| Apprentice Seer | — | none                      | Becomes Seer on Seer's death                  |
| Aura Seer     | 30  | `auraCheck` (1 target)    | Reveals "special" vs villager/wolf            |
| Beholder      | 0   | none (first night only)   | Learns who the Seer is                        |
| P.I.          | 30  | `investigatePair` (2)     | Same team / different team                    |
| Nostradamus   | 0   | none                      | Moderator-assigned prediction; informed when true |

### 13.3 Village — Protective

| Role     | Pri | Abilities                | Passives / Notes                          |
| -------- | --- | ------------------------ | ----------------------------------------- |
| Bodyguard| 20  | `protect` (1)            | Prevents night kill on target             |
| Priest   | 20  | `bless` (1, night 1 + nightly) | Next kill on blessed target fails   |

### 13.4 Village — Disruption / Utility

| Role        | Pri | Abilities                 | Passives / Notes                            |
| ----------- | --- | ------------------------- | ------------------------------------------- |
| Witch       | 60  | `heal` (1-shot), `poison` (1-shot) | Two potions, once each per game      |
| Spellcaster | 10  | `silence` (1)             | Target can't speak next day                 |
| Old Hag     | 10  | `skipDay` (1)             | Target can't participate next day           |
| Mayor       | —   | none                      | Vote weight 2                               |
| Martyr      | —   | `martyrSwap` (trigger)    | Replaces a pending death                    |
| Troublemaker| —   | `doubleVote` (1-shot, day)| Two eliminations that day                   |
| Mason       | 0   | none (first night)        | Knows other Masons                          |
| Ghost       | —   | `writeClue` (day, 1 char) | Dies night 1 regardless; one letter/day     |
| Insomniac   | 80  | none (passive)            | Learns if an adjacent neighbor woke         |
| Thing       | 80  | `tap` (adjacent)          | Tapped player notified of contact           |
| Little Girl | 40  | `peek` (during wolf phase)| Risk: caught → wolves learn her             |

### 13.5 Village — Conditional / Transforming

| Role        | Notes                                                                 |
| ----------- | --------------------------------------------------------------------- |
| Cursed      | Village until attacked by wolves → becomes werewolf                   |
| Wild Child  | Chooses role model night 1; on its death → becomes werewolf           |
| Doppelgänger| (See Special) copies role on target's death                           |
| Drunk       | Villager until night 3 → remembers hidden assigned role               |
| Lycan       | Villager but reads as werewolf to investigations                      |

### 13.6 Village — Death-triggered

| Role     | Notes                                                              |
| -------- | ------------------------------------------------------------------ |
| Hunter   | On death, chooses a living player to also die                      |
| Diseased | If killed by wolves, wolves lose next night's kill                |
| Old Man  | If lynched, all players lose special abilities (teams unchanged)   |
| Tough Guy| If attacked, survives until following night then dies             |

### 13.7 Village — Vote / Lynch modifiers

| Role         | Notes                                                  |
| ------------ | ------------------------------------------------------ |
| Mayor        | Vote weight 2                                          |
| Pacifist     | Must abstain                                           |
| Village Idiot| Must vote                                              |
| Prince       | Cannot be lynched; role revealed on failed lynch       |

### 13.8 Werewolf team

| Role        | Pri | Abilities / Notes                                            |
| ----------- | --- | ------------------------------------------------------------ |
| Werewolf    | 40  | Pack kill (shared vote)                                      |
| Big Bad Wolf| 40  | If victim adjacent to BBW, may also kill its neighbors       |
| Black Wolf  | 70  | Once/game infect victim instead of kill                      |
| Dire Wolf   | 40  | Chooses companion night 1; dies if companion dies           |
| Dream Wolf  | 40  | Counts as wolf, doesn't wake (no action)                    |
| Fruit Brute | 40  | Loses kill ability if last wolf                             |
| Lone Wolf   | 40  | Personal win: last living wolf                              |
| Minion      | —   | Knows wolves; wolves don't know minion                      |
| Sorcerer    | 30  | Investigates: wolf / seer / neither                         |
| White Wolf  | 40/50| Alternate nights: extra solo kill (any player)              |
| Wolf Cub    | 40  | On death: wolves get 2 kills next night                     |
| Wolf Man    | 40  | Wolf but reads as villager to investigations                |

### 13.9 Neutral — Solo killers

| Role       | Pri | Win Condition                  |
| ---------- | --- | ------------------------------ |
| Chupacabra | 50  | Last player alive              |
| Sasquatch  | 50  | Last player alive (awakens later) |
| Bloody Mary| —   | Last player alive (on-killer revenge) |
| Bogeyman   | 40  | All night-action roles dead    |

### 13.10 Neutral — Faction builders

| Role        | Pri | Win Condition                       |
| ----------- | --- | ----------------------------------- |
| Count       | 70  | Vampire team outnumbers others      |
| Vampire     | 40  | (faction) Outnumber others          |
| Cult Leader | 70  | All living players are cult         |

### 13.11 Neutral — Objective-based

| Role        | Win Condition                                              |
| ----------- | ---------------------------------------------------------- |
| Tanner      | Be lynched                                                 |
| Hoodlum     | Be alive at end after both chosen targets are dead         |
| Leprechaun  | Be holding the gold at game end                            |

### 13.12 Plain

| Role     | Notes                                  |
| -------- | -------------------------------------- |
| Villager | No abilities; discussion + voting only |

---

## 14. Night Resolution Pipeline

The night phase is the engine's most complex flow. It runs in **priority
passes**, consuming queued actions and producing effects, then resolves deaths
once at dawn.

### 14.1 Steps

1. **Collect**: gather all `nightAction` inputs for the current night.
2. **Validate each** independently (target legality, usage limits).
3. **Sort** by priority, then seat order.
4. **Pass through priorities** in ascending order:
   - At each priority, run all ability handlers.
   - Handlers return effects; effects are **queued**, not immediately applied
     (so a later priority can interact with them — e.g. Witch heal canceling
     poison).
5. **Apply effects** in queue order:
   - `protect` marks a target protected for this night.
   - Werewolf `kill` queues a pending death unless target is protected.
   - Independent kills (Chupacabra, Sasquatch, White Wolf) queue their own
     deaths.
   - `poison` queues a pending death.
   - `heal` cancels a pending death on its target.
   - Conversions (`infect`, `convertCult`, `convertVampire`) are scheduled to
     apply at dawn after death resolution (a converted player who also dies
     this night stays dead).
6. **Death resolution** (dawn):
   - Apply pending deaths; Bodyguard/Priest protections consume first.
   - Trigger on-death passives in order: Hunter revenge, Diseased flag,
     Wolf-Cub enraged flag, Old-Man lynch-only (skip at night), Dire Wolf
     companion death, Cupid heartbreak, Doppelgänger role copy, etc.
   - Run martyr interception *before* final death commit (Martyr may swap).
7. **Conversions apply** to survivors.
8. **Clear expired effects** (nextDawn, etc.).
9. **Emit events** for each death, conversion, and notable state change.
10. **Win check**.

### 14.2 Werewolf pack kill special cases

- The pack kill is a **single shared action**: all wolves vote on a target
  during their wake window. The engine records `nightAction` from each wolf
  but resolves only the majority target.
- Tie in wolf vote: depends on house rule (`bogeymanTakesOver` → Bogeyman
  kills; otherwise no kill that night). Default: Bogeyman.
- **Big Bad Wolf**: if chosen victim is adjacent to BBW, BBW may additionally
  kill one or both of its own neighbors. Modeled as a secondary kill effect
  keyed off the pack-kill target's seat.
- **Fruit Brute last-wolf**: the pack-kill ability is suppressed; engine marks
  `killAvailable: false` for the pack that night.
- **Dire Wolf**: death of companion triggers immediate Dire Wolf death at any
  phase; handled by the on-death pipeline.
- **Wolf Cub death**: sets an `enraged` effect for the *next* night → pack gets
  two kills.
- **Dream Wolf**: included in the pack kill vote even though it doesn't "wake"
  (moderator input on its behalf).
- **Lone Wolf / White Wolf**: contribute to pack kill normally; Lone Wolf has
  a personal win overlay; White Wolf's solo kill is a separate priority-50
  action every other night.

---

## 15. Day & Voting Rules

### 15.1 Day phase

- Moderator opens discussion; no engine actions required beyond phase entry.
- Some day abilities exist: Ghost clue, Troublemaker declaration,
  Old-Hag-imposed silence takes effect here.
- Spellcaster/Old-Hag effects whose expiry is `nextDay` clear at end of day.

### 15.2 Voting phase

- Moderator opens nominations (`nominate` actions).
- Once nominations are closed, voting opens (`vote` actions).
- `Pacifist.cannotVote` and `Village Idiot.mustVote` enforced by validation.
- `Mayor.voteWeight` applied during tally.
- Tied tally → house rule: `tieBehavior: "noLynch" | "revote" | "random"`.
  Default `noLynch`.

### 15.3 Troublemaker double elimination

- Troublemaker declares before voting begins → `roundsThisDay = 2`.
- Two independent voting/execution rounds run sequentially.
- If first round ties, ability is "wasted" (second round does not occur).

### 15.4 Execution phase

- Tally winner (or no one) is marked dead with cause `"lynch"`.
- **Prince** passive: if target is Prince, lynch fails, role revealed, no
  death. Phase advances anyway.
- **Tanner** passive: if Tanner is lynched, Tanner wins individually and game
  ends.
- **Old Man** passive: if Old Man is lynched, all players lose special
  abilities (passives disabled, abilities disabled) for the rest of the game.
  Team affiliations persist. Already-applied effects persist.
- **Hunter** on-death: Hunter's owner (dead) names a target who also dies.
- Win check after execution.

---

## 16. Death & On-Death Triggers

A single **death pipeline** runs whenever a player dies, regardless of cause.
Triggers run in a fixed order so interactions are deterministic.

```
pendingDeath(player, cause)
  → Martyr interception?       (Martyr may swap, original survives)
  → commit death (player.alive = false)
  → emit playerDied event
  → run onDeath triggers in order:
      1. Hunter         → chooses target to also die (queued)
      2. Diseased       → if killed by wolves, set wolvesSkipNextNight
      3. Wolf Cub       → set wolvesEnragedNextNight (2 kills)
      4. Dire Wolf      → companion (Dire Wolf owner) dies immediately
      5. Cupid/Lovers   → partner dies of heartbreak (chain-safe)
      6. Doppelgänger   → if this was DG's chosen target, DG copies role
      7. Wild Child     → if this was WC's role model, WC becomes wolf
      8. Cursed         → if killed by wolves, instead becomes wolf (pre-commit)
      9. Apprentice Seer→ if this was the Seer, AS becomes Seer
     10. Sasquatch      → check awakening threshold
     11. Bogeyman/Leprechaun/Count win-progression updates
  → re-run pipeline for any new pending deaths (recursive, visited-set guarded)
```

**Important subtleties**

- **Cursed** and **Tough Guy** are *pre-commit* modifications: Cursed survives
  and converts instead of dying; Tough Guy survives and schedules death for the
  following night. These intercept before the death commits.
- The pipeline is **recursive** but guarded by a visited set to prevent infinite
  loops (e.g. two lovers each other's cause).
- **Old Man** lynch-trigger is handled at execution time, not in this generic
  pipeline, because its effect is global not per-death.

---

## 17. Win Conditions

The `RuleEngine → Win Conditions` block. Checked after dawn and after
execution, and on any manual moderator override.

### 17.1 Team wins

| Team     | Condition                                                    |
| -------- | ------------------------------------------------------------ |
| village  | No living werewolves (incl. converted roles)                |
| werewolf | Living werewolves ≥ living non-werewolves                   |
| vampire  | Living vampires > living non-vampires                       |
| cult     | All living players are cult members                         |

### 17.2 Individual / neutral wins

| Role         | Condition                                                   |
| ------------ | ---------------------------------------------------------- |
| Tanner       | Lynched (immediate individual win + game ends)             |
| Hoodlum      | Alive at game end AND both chosen targets dead             |
| Leprechaun   | Holding gold at game end                                   |
| Lone Wolf    | Last living werewolf (overlay on werewolf team win)        |
| White Wolf   | Last living player                                          |
| Chupacabra   | Last living player                                          |
| Sasquatch    | Last living player                                          |
| Bloody Mary  | Last living player                                          |
| Bogeyman     | All players with night actions dead                         |
| Cupid/Lovers | Both lovers alive at game end                               |

### 17.3 Resolution order

1. **Tanner** lynched → Tanner wins, game ends (highest priority, ends game).
2. **Solo-killer last-standing** (White Wolf, Chupacabra, Sasquatch, Bloody
   Mary) → that player wins, game ends.
3. **Bogeyman** objective → Bogeyman wins, game ends.
4. **Team wins** → evaluate village/werewolf/vampire/cult; multiple team wins
   can co-occur (e.g. werewolves reach parity while village is also wiped of
   wolves elsewhere — rare but possible via conversion). First satisfied team
   win is recorded; remaining teams still get evaluated for co-winner display.
5. **Neutral objective wins** (Hoodlum, Leprechaun, Lone Wolf) are overlays
   that may co-occur with a team win.

The engine records `GameResult.winners` (teams) and
`GameResult.individualWinners` (player ids). The UI displays both.

---

## 18. Undo / Redo Engine

Per `architecture.md`, the Undo/Redo engine stores and restores state only —
**no game logic**.

### 18.1 Stacks

```ts
interface UndoEngine {
  undo: GameState[];   // snapshot stack (newest on top)
  redo: GameState[];   // redo stack (newest on top)
  limit: number;       // max undo depth (config; default 100)
}
```

### 18.2 Operations

- **record(prev, next)**: push `prev` onto undo, clear redo, enforce limit.
- **undo(current)**: pop undo → push `current` onto redo → return popped.
- **redo(current)**: pop redo → push `current` onto undo → return popped.
- **clearFuture()**: empty redo (called whenever a new action is processed).

### 18.3 Snapshot strategy

- Full-state snapshots in v1 (state is small: < 100KB even for 30 players).
  Deep-cloning via `structuredClone` is fast enough and simplest.
- If state grows, switch to **action-based history**: store the action and its
  inverse. Deferred until measured as a problem (ponytail: simplest thing that
  works first).

### 18.4 Events on undo/redo

Undo/redo **does not** remove events from `state.events`. Instead:

- On undo: append `{ type: "notification", audience: "moderator", message:
  "undo" }` and replace `state` with the snapshot.
- On redo: similar marker.

The moderator log therefore shows a faithful *interaction* history, while the
game state itself time-travels. This is deliberate: replay debugging depends on
the event stream being append-only.

### 18.5 What cannot be undone

- Seeded RNG state rolls backward correctly because it's part of the snapshot.
- External side effects (a notification already shown to the moderator) cannot
  be "unshown" — but the engine doesn't know about those anyway. The controller
  emits a fresh notification set from the restored state.

---

## 19. Persistence Layer

`architecture.md` Save System: Save, Load, Auto Save, Import, Export,
Serialization.

### 19.1 Format

```ts
interface SaveFile {
  schemaVersion: number;     // bumps on incompatible changes
  engineVersion: string;     // semver of engine that wrote it
  state: SerializedState;    // JSON-safe GameState
  savedAt: string;           // ISO timestamp
}
```

### 19.2 Serialization

- `GameState` is already plain data (no functions, no class instances).
- `rng` is a serializable PRNG state (seed + position), not a function.
- All IDs are strings.
- Effect payloads must be JSON-safe (validated by a serializer test).

### 19.3 Storage adapter (v1)

- `localStorage` keyed by game id. One slot per game.
- Auto-save: debounced 500ms after last action.
- Export: download `SaveFile` as `.ww.json`.
- Import: parse + validate + migrate → load.

### 19.4 Migrations

`migration.ts` holds `Record<fromVersion, (state) => state>`. On load, run
migrations from file version up to current. A migration that fails must surface
a clear error and refuse to load (never silently corrupt).

---

## 20. Infrastructure Services

### 20.1 Logger

`logger.ts` exposes levels `debug | info | warn | error`. Every engine call
logs at `debug`: action in, events out. Errors log at `error`. The log is
in-memory ring buffer (last N entries) plus optional console sink. No file I/O
in v1.

### 20.2 Configuration

`config.ts` holds `GameConfig` defaults and house-rule overrides:

```ts
interface GameConfig {
  playerCount: number;
  roleSet: RoleId[];            // exact composition
  seed?: string;                // optional; generated if absent
  timers: { day: number; voting: number; night: number }; // seconds, 0 = none
  houseRules: HouseRules;
}

interface HouseRules {
  tieBehavior: "noLynch" | "revote" | "random";
  bogeymanTakesOver: boolean;    // wolf-vote tie → Bogeyman kills
  firstNightAllWolvesSeeEachOther: boolean;
  revealRoleOnDeath: boolean;
  allowModeratorKill: boolean;   // manual markDead
  maxUndoDepth: number;
}
```

### 20.3 Random Service

`rng.ts` implements a seeded PRNG. Requirements:

- Deterministic given seed.
- Serializable state.
- Methods: `next()`, `int(max)`, `pick<T>(arr)`, `shuffle<T>(arr)`.

Recommended algorithm: `mulberry32` (small, fast, good enough for a game).
Wrapped to carry its own state object so snapshots capture position.

Used for: role assignment shuffle, tie-break random lynch, random-player
effects.

### 20.4 ID Generator

`ids.ts`: monotonic, prefixed IDs as strings (`"g_"`, `"p_"`, `"e_"`,
`"fx_"`). Cheap, debuggable, collision-free within a session.

---

## 21. Presentation & Controller Layer

### 21.1 Game Controller

The controller is the **only** entry point the UI uses. It owns:

- The current `GameState`.
- The `UndoEngine`.
- The persistence adapter.
- A subscriber set (UI components) notified on state change.

```ts
interface GameController {
  getState(): GameState;
  subscribe(listener: (s: GameState) => void): () => void;
  dispatch(action: Action): Promise<ProcessResult>;   // async for auto-save
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  save(): Promise<void>;
  load(id: string): Promise<void>;
  export(): SaveFile;
  import(file: SaveFile): Promise<void>;
}
```

### 21.2 UI responsibilities

- Render `getState()` filtered by current moderator view (role visibility).
- Translate UI gestures into `Action` objects and call `dispatch`.
- Never compute game state; always read via `selectors.ts`.
- Subscribe to the event stream for log/notifications.

### 21.3 Panels (from `architecture.md`)

Each maps to a React component reading selectors:

- Game Screen — top-level layout.
- Night Action Panel — input form driven by `turn.pending`.
- Day Discussion Panel — log + timer.
- Voting Panel — nominations + vote input + live tally.
- Player List — seats, alive status, role (moderator view toggle).
- Role Information — selected player's role + abilities.
- Moderator Controls — advance phase, reveal role, manual overrides.
- Timer — driven by `config.timers`, client-side, pauses on phase change.
- Game Log Viewer — `state.log` formatted.
- Undo / Redo Buttons — call controller.
- Settings — edit `houseRules`, save/load/export/import.

---

## 22. Seeded Randomness & Determinism

Determinism is what makes undo/redo, replay, and tests reliable.

### 22.1 Rules

- The engine **never** calls `Math.random()`. All randomness goes through the
  injected `rng`, whose state is part of `GameState`.
- The engine **never** reads the system clock for game decisions. Timers are UI
  concerns; expiry is computed from `day`/`phase`, not wall time.
- Role assignment is `rng.shuffle(roleSet)` zipped with seat order. Same seed
  + same roleSet + same seat order → same assignment.
- Tie-break lynches (when `tieBehavior: "random"`) consume one rng roll.

### 22.2 Replay

Because every action is pure and randomness is captured, replaying a saved
`events` + `actions` stream against the same seed reproduces the exact final
state. This is the basis of an integration test harness: record a session,
replay, assert equality.

### 22.3 Determinism test

A CI test must:

1. Start a game with fixed seed + fixed roleSet.
2. Feed a canned action script.
3. Assert the final serialized state equals a committed golden snapshot.

Any change that breaks this is either a deliberate schema bump (update golden)
or a real bug.

---

## 23. House Rules & Configuration

House rules modify rule behavior without code changes. Each is a typed field
on `HouseRules` consulted by the relevant rule module.

| Rule                            | Default       | Affects                              |
| ------------------------------- | ------------- | ------------------------------------ |
| `tieBehavior`                   | `"noLynch"`   | Voting tally tie resolution          |
| `bogeymanTakesOver`             | `true`        | Werewolf-vote tie → Bogeyman         |
| `firstNightAllWolvesSeeEachOther`| `true`       | Wolf-pack mutual knowledge           |
| `revealRoleOnDeath`             | `true`        | Auto-reveal role when player dies    |
| `allowModeratorKill`            | `true`        | Enable `markDead` manual override    |
| `maxUndoDepth`                  | `100`         | Undo stack size                      |

Adding a house rule = add a field + consult it where relevant. No
re-architecture needed.

---

## 24. Error Handling

### 24.1 Validation errors

Returned from `process` as `ValidationError[]`. The UI surfaces them as
non-blocking toasts with stable codes.

### 24.2 Engine errors

Truly unexpected conditions (malformed state, invariant violation) throw a
typed `EngineError` with a code and context. These are bugs; they must surface
loudly, never silently swallow.

### 24.3 Persistence errors

`load` / `import` failures (corrupt file, failed migration) throw
`PersistenceError`. The UI shows a recovery dialog offering "discard" or
"export raw for debugging".

### 24.4 Never

- The engine never shows `alert()`/`confirm()`. UI concern.
- The engine never retries actions automatically. Moderator decides.
- The engine never writes to disk directly. Persistence adapter does that.

---

## 25. Logging & Replay

`architecture.md` Logger lists: Action Log, Error Log, Debug Log, Replay Log.

- **Action Log** — `state.log`: moderator-facing chronological narrative.
- **Error Log** — `logger.error` sink, ring buffer.
- **Debug Log** — `logger.debug`: action in/out per `process` call.
- **Replay Log** — `state.events` + the action sequence (stored separately or
  derivable from snapshots). Supports replay-via-seed (see
  [Determinism](#22-seeded-randomness--determinism)).

---

## 26. Testing Strategy

### 26.1 Layers

1. **Unit — pure functions.** Selectors, validators, individual ability
   handlers, effect appliers, win-condition evaluators. Fast, no setup.
2. **Integration — reducer scenarios.** Drive `process` with action sequences,
   assert resulting state + events. One file per role family.
3. **Property — invariants.** e.g. "after any legal action, every alive
   player's roleId is in the registry", "win check is monotonic once true".
4. **Determinism / golden.** Canned sessions replayed against committed
   snapshots.
5. **UI — controller + components.** Mock the engine, assert the controller
   dispatches correctly and the UI renders state without mutating it.

### 26.2 Per-role tests

Each role gets at minimum:

- Happy path (ability resolves as expected).
- Target validation (illegal targets rejected).
- Interaction with one counter-example (Bodyguard protect cancels wolf kill;
  Witch heal cancels poison; etc.).
- Win-condition test (role's win fires exactly when expected).

### 26.3 Self-checks

Per ponytail policy, every non-trivial module ships a tiny runnable
self-check. Engine modules expose `__selfCheck()` functions invoked by a single
`pnpm selfcheck` script. Failures exit non-zero.

### 26.4 Coverage target

No hard percentage gate. Rule of thumb: every branch in `rules/`, `roles/`,
and `validation/` is exercised by at least one test. UI coverage is best-effort.

---

## 27. Performance & Scale

- Target: 2–30 players, 3–60 role types, games up to ~30 in-game days.
- `process` should complete in < 5ms on a mid-range laptop for typical actions.
- Night resolution is the heaviest path; with ~30 players and ~10 night
  actions it's still O(n) per priority pass.
- State size: structurally shared; undo snapshots use `structuredClone` which
  is fast for this size. Switch to action-history only if profiling demands.
- No memoization needed in v1; selectors are cheap. Add `useMemo` at the UI
  boundary, not in the engine.

If real measurements show a bottleneck, the ponytail comment goes on the
offending module naming the ceiling and the upgrade path.

---

## 28. Accessibility & UX Contracts

- All controls keyboard-reachable; phase-advance, undo/redo, vote input have
  shortcuts.
- Player list uses semantic list markup; alive/dead conveyed by text, not
  color alone.
- Timers have a visible numeric readout + aria-live announcement at 10s.
- Role reveal uses a focus trap so the moderator doesn't leak the role to
  onlookers via scroll/focus.
- Color contrast meets WCAG AA.

These are non-negotiable; accessibility is on the "never lazy away" list.

---

## 29. Security Considerations

v1 is single-device, but we still harden:

- **Save files are untrusted input.** Import validates schema, runs migrations
  in a try/catch, and refuses corrupt files. Never `eval` save contents.
- **No `dangerouslySetInnerHTML`** on any moderator-supplied text (player
  names, notes).
- **Role information is moderator-gated.** The engine emits all events; the UI
  must never render `roleId` for a player unless the moderator has toggled
  visibility. A lint rule forbids reading `player.roleId` directly from UI
  components; it must go through a visibility-aware selector.
- **localStorage** is namespaced (`ww2:game:<id>`) and cleared on explicit
  "delete game" only.

---

## 30. Build Phases / Roadmap

Sequenced so each phase is independently shippable and testable. Do not start
phase N+1 until phase N is green.

### Phase 0 — Foundation

- Repo tooling: strict TS config, test runner, lint, format.
- `infra/rng.ts`, `infra/ids.ts`, `infra/logger.ts`, `infra/config.ts` with
  self-checks.
- `engine/state/*` types + selectors + immutable update helpers.

**Exit:** rng round-trips through serialize; selectors pure and tested.

### Phase 1 — Minimal playable loop

- `GameController`, `reducer`, `process` skeleton.
- Phases: setup → roleReveal → firstNight (no-op) → night (wolves only) → dawn
  → day → voting → execution → gameOver.
- Roles: Villager, Werewolf, Seer. Win conditions: village vs werewolf.
- Undo/redo with full-state snapshots.
- `persistence/serialize.ts` + localStorage adapter + export/import.

**Exit:** full game of Villager+Werewolf+Seer playable end-to-end with undo.

### Phase 2 — Core village & wolf roster

- Bodyguard, Witch, Hunter, Mason, Mayor, Prince, Tanner, Minion, Sorcerer,
  Lycan, Curse/Wild-Child transforms, Doppelgänger, Cupid.
- Effect system fleshed out (protect, poison, heal, silence, infection).
- Death pipeline with on-death triggers.
- Investigation result events.

**Exit:** all common "classic" setups playable.

### Phase 3 — Full catalog

- Every remaining role in `werewolf_role.md`.
- Special items (Amulet, Leprechaun gold).
- Neutral factions (Vampire, Cult).
- Sasquatch awakening, Bogeyman tie-break, White Wolf alt-night, Big Bad Wolf
  adjacency, Dire Wolf companion, Fruit Brute last-wolf.

**Exit:** the entire role catalog is playable and tested.

### Phase 4 — UX polish

- All panels from `architecture.md` wired.
- Timers, notifications, moderator controls.
- Settings UI for house rules.
- Accessibility pass.

**Exit:** shippable v1.

### Phase 5 — Hardening

- Golden replay tests across representative saved games.
- Migration tests for future schema bumps.
- Performance profiling on 30-player games.
- Documentation: every public engine function has a doc comment.

---

## 31. File & Directory Layout

(See [Module Map](#5-module-map). Repeated here as the canonical checklist.)

The engine is a **library** under `src/engine`. The app under `src/app` depends
on it via the controller. Nothing in `src/engine` imports from `src/app` or
`src/controller`. A barrel `src/engine/index.ts` exposes only the public API.

---

## 32. Type Contracts (Reference)

Consolidated reference. Real files own these; this section keeps them in one
place for review.

```ts
// ids
type GameId = string; type PlayerId = string; type EffectId = string;
type EventId = string;

// enums (as string unions for debuggability)
type Team = "village" | "werewolf" | "vampire" | "cult" | "neutral" | "special";
type Phase = "setup" | "roleReveal" | "firstNight" | "night" | "dawn"
           | "day" | "voting" | "execution" | "gameOver";
type DeathCause = "wolfKill" | "independentKill" | "poison" | "lynch"
                | "heartbreak" | "revenge" | "moderator" | "ability";

// public engine API
function createGame(config: GameConfig, players: PlayerSeed[]): GameState;
function process(state: GameState, action: Action): ProcessResult;
function canPerform(state: GameState, action: Action): ValidationError[];
function checkWin(state: GameState): GameResult | null;

// public controller API (see 21.1)
interface GameController { /* ... */ }
```

---

## 33. Worked Examples

### 33.1 Bodyguard protects the wolf target

```
Night 2.
 - Wolves (pri 40) choose to kill P3. → effect: pendingDeath(P3, wolfKill)
 - Bodyguard (pri 20) chose P3.       → effect: protect(P3)
Resolve:
 - protect(P3) consumes the pendingDeath(P3). P3 lives.
Dawn:
 - No deaths. Emit phaseChanged(night→dawn), nothing else.
```

### 33.2 Witch heals then next night Wolf Cub dies

```
Night 3.
 - Wolves kill P5 (Wolf Cub). pendingDeath(P5).
 - Witch heals P5. heal(P5) cancels pendingDeath(P5). P5 lives.
Night 4.
 - Wolves kill P5 again. pendingDeath(P5). No heal left.
Dawn:
 - P5 dies. onDeath(Wolf Cub) → enraged effect: wolves get 2 kills next night.
Night 5.
 - Pack kill resolves with budget 2. Two pendingDeaths created.
```

### 33.3 Cursed attacked by wolves

```
Night 2.
 - Wolves target P7 (Cursed).
Pre-commit check: Cursed passive intercepts wolfKill.
 - P7.alive stays true. P7.roleId = "werewolf". team(vampire/cult/...) re-derived.
 - Emit roleChanged(P7, cursed→werewolf). No death event.
```

### 33.4 Hunter lynched, shoots a wolf

```
Voting day 3.
 - Tally elects P4 (Hunter). cause = lynch.
Execution:
 - pendingDeath(P4, lynch).
 - onDeath(Hunter): Hunter's owner names P9 (a wolf). queue pendingDeath(P9, revenge).
 - P4 commits dead. P9 commits dead.
 - Win check: P9 was last wolf → village wins.
```

### 33.5 Troublemaker double vote wastes on tie

```
Day 4.
 - Troublemaker declares doubleVote. roundsThisDay = 2.
 - Round 1 voting ties P2 / P6. tieBehavior noLynch.
 - Ability wasted: round 2 does not run. roundsThisDay reset to 0 at phase exit.
```

### 33.6 Doppelgänger's target dies

```
Night 5.
 - P1 (Seer) dies to wolves. P1 was Doppelgänger P8's chosen target.
onDeath(P1):
 - Doppelgänger passive fires: P8.roleId = "seer", gains Seer abilities.
 - P8.team re-derived (village). Emit roleChanged(P8, dg→seer).
```

### 33.7 Undo a misclicked vote

```
Voting day 2.
 - Moderator accidentally votes P3 instead of P2.
 - dispatch(vote) → state records vote → snapshot pushed.
 - Moderator hits Undo.
 - Controller: undoEngine.undo(current) → returns prev snapshot → state restored.
 - Redo stack now holds the misclicked state in case of re-mistake.
 - Event log appends { notification: "undo" }. The vote event from the
   misclick remains in history (append-only) but no longer reflects state.
```

---

## 34. Open Questions

Decisions deferred until the relevant phase. Each is tagged with the phase that
must resolve it.

- **[P2]** When Witch heals and Bodyguard also protects the same target the
  same night, does the Bodyguard protection get "used"? House rule needed.
- **[P2]** Does Silenced player's vote silently no-op, or is the vote action
  rejected at validation? Lean: reject with stable error code.
- **[P3]** Vampire/Count interaction with Cult: can a Cult Leader recruit a
  Vampire? Default no (different faction). Confirm.
- **[P3]** Sasquatch awakening threshold: "enough players have died" — define
  as configurable `awakenAtDeaths: number` (default: half of starting count).
- **[P3]** Bogeyman objective "all players with night actions are dead" — does
  this include investigative-only and passive-only roles? Define a flag
  `hasNightAction` per role.
- **[P4]** Should timers auto-advance phases, or only alert? Lean: alert only;
  moderator confirms every transition.
- **[P4]** Mobile layout priority. Moderator is likely on a tablet/laptop;
  phone is secondary. Confirm target devices.
- **[P5]** Localization of rule text — keep English-only in v1, but factor all
  display strings through a single module to ease future i18n.

---

## 35. Glossary

- **Action** — a UI-originated command processed by the engine reducer.
- **Ability** — an active, targetable power a role can exercise (Seer
  investigate, Bodyguard protect).
- **Passive** — an always-on or trigger-based role feature that doesn't consume
  an action (Mayor vote weight, Lycan detection appearance).
- **Effect** — a queued, typed modification to resolution (protect, poison,
  silence, convert).
- **Phase** — a coarse state of the game turn (night, day, voting, ...).
- **Step** — a fine-grained position within a phase (e.g. which role is acting
  at night).
- **Pack kill** — the shared werewolf-team night kill.
- **Dawn resolution** — the moment pending deaths and conversions are
  committed at the end of night.
- **On-death trigger** — a passive that fires when its owner dies (Hunter,
  Diseased, Wolf Cub).
- **Conversion** — a permanent role/team change (infect, recruit, copy).
- **Snapshot** — a serialized `GameState` stored by the undo engine.
- **Audience** — who may see an event: a player, the moderator, or everyone.
- **House rule** — a configurable behavior switch on `HouseRules`.
- **Seed** — the deterministic input to the PRNG; makes a game reproducible.
- **Golden replay** — a committed saved session used as a regression baseline.

---

_End of plan._

# 02 — Engine Rules Layer Implementation Plan

> Focused implementation contract for `src/engine/rules/` (7 files, all
> currently empty stubs). This plan is binding for the rule-engine slice of
> [`werewolf_engine.md`](./werewolf_engine.md); it does not restate that
> document, it scopes a concrete build order and per-file spec for `rules/`
> only.
>
> **Status:** Planning. Anything unresolved here is listed in
> [§9 Open Decisions](#9-open-decisions) and must be settled before the file
> it touches is written.
>
> **Prerequisite:** [`01_engine_implementation_plan.md`](./01_engine_implementation_plan.md)
> is **done** — the `state/` slice (types, factories, selectors,
> self-checks) is implemented and green. Rules import from it; they do not
> redefine state types.

---

## 1. Scope & References

**In scope:** the 7 files under `src/engine/rules/`:

```
rules/
├── setupRules.ts       # role assignment, first-night setup wiring
├── nightRules.ts       # night resolution pipeline (priority passes → effects)
├── dayRules.ts         # day-phase hooks (silence/skipDay expiry, day abilities)
├── votingRules.ts      # nominations, tally, ties, Troublemaker, execution
├── deathRules.ts       # the recursive death + on-death pipeline
├── winConditions.ts    # team + individual win evaluation, resolution order
└── specialRules.ts     # role-specific hooks (conversions, lovers, items)
```

**Authoritative sources (read before writing any file):**

- [`docs/werewolf_engine.md`](./werewolf_engine.md)
  - §8 Action System (processor contract, atomicity)
  - §9 Effect System (kinds, expiry, stacking)
  - §12 Role System (AbilityHandler / PassiveHandler, priority bands)
  - §13 Role Catalog (engine mapping table)
  - §14 Night Resolution Pipeline
  - §15 Day & Voting Rules
  - §16 Death & On-Death Triggers
  - §17 Win Conditions
  - §23 House Rules
  - §32 Type Contracts (`DeathCause`)
- [`docs/architecture.md`](./architecture.md) Domain Layer → Rule Engine block.
- [`docs/werewolf_role.md`](./werewolf_role.md) per-role text (abilities,
  win conditions, interactions).
- [`docs/01_engine_implementation_plan.md`](./01_engine_implementation_plan.md)
  for the state-layer types and conventions rules must consume.

**Out of scope:** `state/` (done), `actions/`, `phases/`, `roles/registry.ts`,
`roles/catalog/*`, `events/`, `validation/`, `history/`, `persistence/`,
`infra/`, `controller/`, `app/`. Those have their own tickets. Rules import
types from `state/` and `events/types`; everything else is passed in.

---

## 2. Layer Boundary

The rules layer is the **game-logic layer**. It owns the resolution pipelines
(night, dawn/death, day/voting, win-check) and the effect appliers. It reads
`GameState` and produces a **new** `GameState` plus a **journal** of plain
facts that the event generator turns into `GameEvent`s.

### 2.1 What rules/ owns

- **Resolution pipelines**: the ordered algorithms in master plan §14, §15,
  §16, §17. Pure functions over `(state, ctx) → RuleResult`.
- **Effect appliers**: one function per `EffectKind` describing how that
  effect mutates resolution (e.g. `protect` consumes a pending death,
  `heal` cancels a pending death, `infect` schedules a conversion).
- **Win-condition evaluators**: one per `WinConditionId`, plus the resolution
  order in §17.3.
- **Death pipeline**: the recursive, visited-set-guarded on-death trigger
  sequence in §16.
- **House-rule consultation**: every branch that depends on a `HouseRules`
  field reads it from `ctx.config.houseRules`. Rules never hard-code a
  house-rule default that already lives in `@/infra/config`.

### 2.2 The `RuleContext`

Rules never reach for globals. Everything they need is threaded through a
single context object, constructed once per `process()` call by the action
processor:

```ts
interface RuleContext {
  state: GameState;
  registry: RoleRegistry;          // value, from roles/registry.ts (passed in)
  rng: Rng;                        // wrapped PRNG from @/infra/rng
  id: IdGenerator;                 // from @/infra/ids, for effect/event ids
  config: GameConfig;              // house rules + roleSet + timers
  now: { day: number; phase: Phase }; // == state.turn, surfaced for brevity
}
```

- `registry` is the one **value import** rules are allowed from outside
  `state/`. It is passed in, never imported as a singleton, so rules stay
  testable with a fake registry. The *type* import (`RoleRegistry`) is fine;
  the *instance* always comes via `ctx`.
- `rng` is the wrapped, stateful PRNG. Rules that need randomness (tie-break
  lynch, role-shuffle) call `ctx.rng.*` and the new `RngState` is written
  back into the returned state. **No `Math.random()`.**
- `id` issues `fx_*` / `evt_*` ids so produced effects/events are unique.

### 2.3 The `RuleResult`

Every rule entry point returns the same shape:

```ts
interface JournalEntry {
  kind: "playerDied" | "roleChanged" | "effectApplied"
      | "effectExpired" | "phaseAdvanced" | "info";
  playerId?: PlayerId;
  detail?: unknown;               // JSON-safe, kind-specific
}

interface RuleResult {
  state: GameState;               // new state (never the input reference)
  journal: JournalEntry[];        // facts for the EventGenerator
}
```

- The **EventGenerator** (own ticket) maps `journal` → `GameEvent[]`. Rules
  do not construct `GameEvent`s; they emit plain facts. This keeps rules free
  of audience/format concerns (master plan §10) and avoids a circular import
  into `events/generator.ts`.
- Returning the new state + journal (rather than mutating in place) preserves
  atomicity: `process()` either commits the whole `RuleResult` or nothing.
  Rollback is the undo engine's job at action granularity (§8.3).

### 2.4 What rules/ imports

| From                  | What                                   | How        |
| --------------------- | -------------------------------------- | ---------- |
| `@/engine/state/*`    | all types, factories, selectors        | value + type |
| `@/engine/events/types` | `GameEvent` (for journal→event mapping helpers, if any) | type only |
| `@/engine/roles/registry` | `RoleRegistry`                     | type only  |
| `@/infra/ids`         | `IdGenerator`, id types                | value      |
| `@/infra/rng`         | `Rng`                                  | value      |
| `@/infra/config`      | `GameConfig`, `HouseRules`             | type only  |
| `@/infra/logger`      | `EngineError`                          | value      |

### 2.5 What rules/ never does

- No imports from `@/app`, `@/controller`, `@/engine/actions`,
  `@/engine/phases`, `@/engine/events/generator`, `@/engine/events/log`,
  `@/history`, `@/persistence`.
- No `Math.random()`, no `Date.now()`, no `window`, no `localStorage`.
- No class instances stored on state. Rule-internal helpers may be closures,
  but everything placed on `GameState` is plain JSON data.
- No direct event emission. Rules write `journal`; the generator formats.
- No phase *transition enforcement* (that is `phases/phaseManager.ts` +
  `validation/phase.ts`). Rules may *request* an advance by setting
  `state.turn`, but the legality of the transition is validated upstream.
- No network, no async. Every rule function is synchronous and pure.

---

## 3. Conventions

### 3.1 Immutability

State is immutable by convention (inherited from `01` §3.1). Rules return
**new** state objects via spread; they never mutate `ctx.state` or its nested
arrays in place. A single shared helper, `patchState(state, partial)`, may
live in `nightRules.ts` or a tiny `rules/_util.ts` if more than two files need
it — do not add it preemptively (ponytail: add when a second caller appears).

When a rule must update one player, it uses the pattern:

```ts
const players = state.players.map(p =>
  p.id === targetId ? { ...p, alive: false } : p
);
return { state: { ...state, players }, journal: [...] };
```

No `structuredClone` inside rules — that is the undo engine's job.

### 3.2 Pure + deterministic

Given the same `ctx.state`, `ctx.rng` state, and `ctx.config`, a rule must
produce byte-identical output. The only source of entropy is `ctx.rng`, and
its post-call state is captured in the returned `state.rng`. This is what
makes undo/redo and golden replay work (master plan §22).

### 3.3 Effect application order

Effects produced during a night resolve in **queue order within a priority
band**, bands ascending (§12.2). Cross-band interactions (Witch `heal`
canceling an earlier `poison`) are resolved by the **death-resolution step**
at dawn, not by re-ordering the queue. See `nightRules.ts` §5.2.

### 3.4 House-rule defaults

Rules never duplicate a default that lives on `HouseRules`. If a field is
missing on `ctx.config.houseRules`, that is a programmer error → throw
`EngineError("INVALID_CONFIG", ...)`. The infra config layer guarantees
defaults; rules assume the object is complete.

### 3.5 DeathCause

`DeathCause` is defined **here**, in `deathRules.ts`, not in `state/`. It is
a rule-level enum consumed by the death pipeline and the journal; state only
stores it opaquely inside effect payloads and journal details. Mirrors master
plan §32:

```ts
type DeathCause =
  | "wolfKill" | "independentKill" | "poison" | "lynch"
  | "heartbreak" | "revenge" | "moderator" | "ability";
```

Re-exported from `deathRules.ts`; imported by `nightRules`, `votingRules`,
and `events/generator` as needed.

### 3.6 Self-checks (ponytail)

Each rule module exports a `__selfCheck()` that builds a tiny fixture
`GameState` (reusing the fixture builder from `selectors.__selfCheck` — see
§5.0) and asserts one canonical scenario per non-trivial branch. Run via the
existing `pnpm selfcheck` script. No new test framework.

### 3.7 No comments

Per repo convention, code files carry no comments except `ponytail:` markers
naming deliberate shortcuts and their upgrade path.

---

## 4. Dependency Graph & Build Order

```
                  state/* (DONE) ──┐
                                 ├──▶ setupRules ──────────────┐
                                 │                              │
                                 ├──▶ winConditions ────────────┤
                                 │                              │
                                 ├──▶ deathRules ◀──┐           │
                                 │                  │           │
                                 ├──▶ nightRules ───┤           │ (deathRules
                                 │                  │           │  used by night
                                 ├──▶ votingRules ──┤           │  + voting)
                                 │                  └───────────┤
                                 ├──▶ dayRules                  │
                                 │                              │
                                 └──▶ specialRules ◀────────────┘
```

**Build order (each row ships before the next):**

| Step | File              | Why this order                                                          |
| ---- | ----------------- | ----------------------------------------------------------------------- |
| 1    | `setupRules.ts`   | Leaf among rules. Role assignment is needed before any night/day logic. |
| 2    | `winConditions.ts`| Independent of pipelines; reads state + registry only. Needed by dawn/execution exit checks. |
| 3    | `deathRules.ts`   | Core primitive. `nightRules` and `votingRules` both depend on the death pipeline. |
| 4    | `nightRules.ts`   | Depends on `deathRules`. The heaviest pipeline.                         |
| 5    | `votingRules.ts`  | Depends on `deathRules` (execution → on-death triggers).                |
| 6    | `dayRules.ts`     | Thin. Mostly expiry + a couple of day abilities.                        |
| 7    | `specialRules.ts` | Aggregator of role-specific hooks (lovers, items, conversions). Last; imports the above. |

Rows 1–2 are independent and may be built in parallel. Row 3 blocks rows 4–5.
Row 7 blocks nothing downstream but depends on everything, so it lands last.

---

## 5. Per-File Specification

Each spec lists: **exports**, **deps**, **key decisions**, **self-check**.

### 5.0 Shared test fixture

Several self-checks need a hand-built `GameState`. Rather than duplicate it,
add **one** fixture builder to the first rule file that needs it
(`setupRules.ts`) and re-export:

```ts
function makeFixtureState(opts?: {
  players?: { id: string; roleId: string; alive?: boolean; seat?: number }[];
  phase?: Phase;
  day?: number;
  effects?: Effect[];
}): { state: GameState; registry: RoleRegistry };
```

It reuses the `mockRegistry` pattern already in `selectors.__selfCheck`. If a
second file needs a richer fixture, extend this builder — do not fork it
(ponytail: single fixture source).

---

### 5.1 `setupRules.ts`

**Exports**

```ts
function assignRoles(state: GameState, ctx: RuleContext, override?: RoleId[]): RuleResult;
function firstNightSetup(state: GameState, ctx: RuleContext): RuleResult;
function __selfCheck(): void;
```

**Deps:** `state/gameState`, `state/player`, `state/role`, `state/selectors`,
`@/infra/rng`, `@/infra/ids`.

**Key decisions**

- `assignRoles` shuffles `state.config.roleSet` via `ctx.rng.shuffle`, zips
  the result with players in seat order, and writes `player.roleId` and
  `player.originalRoleId`. It also stores the ordered `RoleId[]` on
  `state.roleAssignment` for record-keeping. If `override` is provided
  (manual moderator assignment), it is used as-is after a length check
  against `players.length` — no shuffle, no rng consumption.
- The function is **idempotent on failure**: if `roleSet.length !==
  players.length`, it throws `EngineError("ROLESET_MISMATCH", ...)` and
  leaves state untouched.
- `firstNightSetup` wires setup-only roles (Cupid `chooseLovers`,
  Doppelgänger `chooseTarget`, Wild Child role-model choice, Mason mutual
  knowledge, Dire Wolf companion, Beholder learns Seer). It does **not**
  resolve those choices — it enqueues the corresponding `PendingAction`s at
  priority 0 onto `state.turn.pending` for the night pipeline to consume.
  House rule `firstNightAllWolvesSeeEachOther` is consulted to seed wolf
  mutual `knownBy` entries.
- No event emission. The journal records `roleChanged` (none here, roles are
  first assigned) and `info` entries for the moderator log.

**Self-check:** with a fixed seed and a 5-player/5-role fixture, assert
`assignRoles` produces a deterministic assignment (same seed → same output);
assert `override` bypasses the shuffle; assert length mismatch throws.

---

### 5.2 `nightRules.ts`

**Exports**

```ts
function resolveNight(state: GameState, ctx: RuleContext): RuleResult;
function applyEffect(state: GameState, ctx: RuleContext, effect: Effect): GameState;
function packKillTarget(state: GameState, ctx: RuleContext): PlayerId | null;
function __selfCheck(): void;
```

**Deps:** `state/*`, `deathRules` (for dawn death resolution), `specialRules`
(type only, for conversion scheduling — see §5.7), `@/infra/ids`.

**Key decisions**

- `resolveNight` implements master plan §14.1 in order:
  1. **Collect** — read `state.turn.pending`.
  2. **Validate each** — delegate target legality to `validation/` (already
     done upstream by `process`); here we only drop actions whose actor died
     mid-night (defensive; should not happen if validation is correct).
  3. **Sort** — by `priority` ascending, then by actor `seat` ascending
     (§12.2 tie-break). Stable sort.
  4. **Priority passes** — iterate bands 0→90. Within a band, invoke each
     ability handler from `ctx.registry`. Handlers return `Effect[]`; these
     are queued onto an internal `Effect[]`, **not** applied yet.
  5. **Apply queued effects** in queue order via `applyEffect` (see below).
  6. **Dawn death resolution** — call `deathRules.resolveDeaths(state, ctx,
     pendingDeaths)`. Conversions apply to survivors *after* deaths commit.
  7. **Clear expired effects** — filter `state.effects` by `isExpired(e,
     ctx.now)` for `nextDawn` expiry.
  8. **Journal** — emit `effectApplied`, `playerDied`, `effectExpired` facts.
- `applyEffect` is the per-kind applier (master plan §9). It is a `switch`
  over `EffectKind`, **not** a registry — the effect kinds are a closed union
  from `state/effects.ts`, and adding one means updating this switch plus the
  union together (deliberate schema bump). Each case returns a new `state`:
  - `protect` → records target as protected for this night (transient set on
    a rule-local `Set<PlayerId>`, not on `state`).
  - `heal` → removes the matching pending death for target (cancel).
  - `poison` → enqueues a pending death with cause `"poison"`.
  - `infect` / `convertCult` / `convertVampire` → schedules a conversion in
    a rule-local queue, applied post-death (§14.1 step 7).
  - `silence` / `skipDay` / `voteWeight` / `cannotVote` / `mustVote` → these
    persist on `state.effects` and are read by day/voting rules; the applier
    just ensures they are present (they were already pushed during enqueue).
  - `diseased` / `enraged` → set rule-local flags for the *next* night's pack
    kill budget (`diseased` → 0 kills, `enraged` → 2 kills).
  - `blessed` → marks target as bless-protected (one-shot kill cancel).
  - `markedForDeath` / `revealAura` / `investigationResult` → moderator-only
    records; applier is a no-op beyond persistence.
- **Effect stacking** (§9.3) is handled inside `applyEffect`:
  - Multiple `protect` on same target → first consumes, rest ignored.
  - `poison` + `heal` same night same target → both cancel (heal removes the
    poison's pending death).
  - `infect` overrides a pending wolf-kill death for that target (the target
    converts instead of dying).
  - Permanent conversions never stack; the latest wins (last-write on
    `roleId`).
- `packKillTarget` resolves the shared wolf vote: collects all `nightAction`s
  with ability `"nightKill"` from wolves, takes the majority target. Tie →
  house rule `bogeymanTakesOver`: if true, Bogeyman kills (enqueue a
  Bogeyman kill effect); else no kill that night. `enraged` flag doubles the
  kill budget to 2 (two distinct majority targets, or the top two). Dream
  Wolf is included in the vote (moderator input on its behalf). Fruit Brute
  last-wolf suppresses the kill entirely.
- **Big Bad Wolf** adjacency kill: if the pack-kill target is adjacent (seat
  ±1) to a Big Bad Wolf, a secondary kill effect is enqueued for BBW's chosen
  neighbor(s). Modeled off the target's seat via `selectors.neighborsOf`.
- **No `Math.random`**: tie-breaks consume `ctx.rng`.

**Self-check:** the Bodyguard-protects-wolf-target scenario (master plan
§33.1): wolves kill P3, Bodyguard protects P3 → P3 lives. Plus the
Wolf-Cub-enraged scenario (§33.2): assert the next night's budget is 2.

---

### 5.3 `deathRules.ts`

**Exports**

```ts
type DeathCause = "wolfKill" | "independentKill" | "poison" | "lynch"
                | "heartbreak" | "revenge" | "moderator" | "ability";

interface PendingDeath {
  playerId: PlayerId;
  cause: DeathCause;
  killerId?: PlayerId;          // for revenge/heartbreak attribution
}

function resolveDeaths(state: GameState, ctx: RuleContext, pending: PendingDeath[]): RuleResult;
function runDeathPipeline(state: GameState, ctx: RuleContext, death: PendingDeath, visited: Set<PlayerId>): RuleResult;
function __selfCheck(): void;
```

**Deps:** `state/*`, `@/infra/ids`. (`specialRules` is invoked via a callback
hook to avoid a cycle — see §5.7 and §9.2.)

**Key decisions**

- `resolveDeaths` is the dawn/execution entry point. It takes the batch of
  pending deaths for this phase and runs `runDeathPipeline` for each,
  threading a single `visited: Set<PlayerId>` to guard against infinite
  recursion (two lovers each other's cause — §16).
- `runDeathPipeline` implements the §16 ordered trigger list. For a single
  `PendingDeath`:
  1. **Pre-commit intercepts** (these can *cancel* the death):
     - **Cursed**: if `cause === "wolfKill"` and target is Cursed → target
       survives, `roleId` becomes `"werewolf"`, journal `roleChanged`. No
       death.
     - **Tough Guy**: if `cause === "wolfKill"` → target survives, enqueues a
       `markedForDeath` effect for the following night. No death this dawn.
     - **Martyr**: if a living Martyr chooses to intercept → original target
       survives, Martyr becomes the new `PendingDeath` (cause `"ability"`).
       Recurse on the Martyr.
  2. **Commit death**: `player.alive = false`.
  3. **Journal** `playerDied` with cause + killerId.
  4. **On-death triggers** in fixed order (§16):
     1. **Hunter** → enqueue a `PendingDeath` for Hunter's chosen target
        (cause `"revenge"`). Recurse.
     2. **Diseased** → if `cause === "wolfKill"`, set `diseased` flag for
        next night (no kill). Journal `effectApplied`.
     3. **Wolf Cub** → set `enraged` flag for next night (2 kills). Journal.
     4. **Dire Wolf** → if the dead player was a Dire Wolf's companion,
        enqueue `PendingDeath` for the Dire Wolf (cause `"heartbreak"`).
        Recurse.
     5. **Cupid / Lovers** → if the dead player had a living lover, enqueue
        `PendingDeath` for the lover (cause `"heartbreak"`). Chain-safe via
        `visited`.
     6. **Doppelgänger** → if the dead player was a DG's chosen target, the
        DG copies the dead player's `roleId`. Journal `roleChanged`. (The DG
        does **not** die.)
     7. **Wild Child** → if the dead player was WC's role model, WC becomes
        werewolf. Journal `roleChanged`.
     8. **Apprentice Seer** → if the dead player was the Seer, the AS becomes
        Seer. Journal `roleChanged`.
     9. **Sasquatch** → increment a death counter; if it crosses the
        awakening threshold (house rule / config), mark Sasquatch awakened.
     10. **Bloody Mary** → if she just died, enqueue `PendingDeath` for her
         killer (cause `"revenge"`), if the killer is living. Recurse.
     11. **Bogeyman / Leprechaun / Count** → win-progression bookkeeping
         only; no deaths. These are consulted again by `winConditions`.
  5. **Recurse** for any newly enqueued deaths, guarded by `visited`.
- **Old Man** is **not** in this pipeline — its lynch-trigger is global and
  handled in `votingRules` execution step (§16 note).
- `DeathCause` is exported here and re-used everywhere (§3.5).
- The pipeline is **synchronous and pure**: it returns a `RuleResult` with
  the accumulated state changes and journal. Recursion is implemented by
  folding the recursive `RuleResult` back into the running state.

**Self-check:** the Hunter-shoots-wolf scenario (§33.4): Hunter lynched,
names a wolf, both die, win-check fires. Plus the lovers chain: two lovers,
one dies → both die, `visited` prevents infinite loop.

---

### 5.4 `votingRules.ts`

**Exports**

```ts
function recordNomination(state: GameState, ctx: RuleContext, nominatorId: PlayerId, targetId: PlayerId): RuleResult;
function openVoting(state: GameState, ctx: RuleContext): RuleResult;
function recordVote(state: GameState, ctx: RuleContext, voterId: PlayerId, target: VoteTarget): RuleResult;
function resolveTally(state: GameState, ctx: RuleContext): RuleResult;
function executeOutcome(state: GameState, ctx: RuleContext): RuleResult;
function __selfCheck(): void;
```

**Deps:** `state/*`, `deathRules`, `@/infra/rng`.

**Key decisions**

- **Nominations** (`recordNomination`) append to a rule-local nomination list
  stored on `state.turn.step` payload (or a dedicated field — see §9.3).
  Once `openVoting` is called, nominations close.
- **Voting** (`recordVote`) writes into the current `VoteTally` (the last
  entry of `state.votes`). Validation (Pacifist cannot vote, Village Idiot
  must vote, Silenced rejected — §34 open question [P2]) is performed
  upstream by `validation/rules.ts`; `recordVote` trusts it and only writes.
- **Tally resolution** (`resolveTally`) uses
  `selectors.computeVoteTotals` (already implemented) to get weighted
  totals, then resolves the winner:
  - Clear max → that player is the lynch target.
  - Tie → house rule `tieBehavior`:
    - `"noLynch"` → no target this round.
    - `"revote"` → return a `RuleResult` that signals the controller to
      re-open voting (journal `info: "revote"`). No execution.
    - `"random"` → pick one tied target via `ctx.rng`. Consumes one roll.
  - **Prince**: if the resolved target is Prince, lynch fails, Prince's role
    is revealed (journal `roleChanged`-ish / `info`), no death. Phase still
    advances.
  - **Tanner**: if the resolved target is Tanner, this is an immediate
    individual win — delegate to `winConditions` which ends the game.
- **Troublemaker** double-elimination (§15.3): if a Troublemaker declared
  `doubleVote` before voting, `state.votes` holds two `VoteTally` entries
  for this day (`round: 1` and `round: 2`). `resolveTally` runs per round.
  If round 1 ties (under `noLynch`), the ability is wasted and round 2 is
  skipped — journal `info: "troublemaker_wasted"`.
- **Execution** (`executeOutcome`) takes the resolved target, enqueues a
  `PendingDeath` with cause `"lynch"`, and calls `deathRules.resolveDeaths`.
  Then runs the **Old Man** global lynch trigger (disable all special
  abilities for the rest of the game — set a `state`-level flag; see §9.4).
  Then runs `winConditions.check`.
- **Mayor** vote weight is already applied by `selectors.computeVoteTotals`
  via the `voteWeight` effect; voting rules only need to ensure the Mayor's
  effect is present on `state.effects` (set during role assignment /
  `specialRules`).

**Self-check:** a 5-vote fixture where P3 gets 3 votes, P5 gets 2 → P3 is
lynched. Plus a tie under `noLynch` → no target. Plus the
Troublemaker-wasted-on-tie scenario (§33.5).

---

### 5.5 `dayRules.ts`

**Exports**

```ts
function enterDay(state: GameState, ctx: RuleContext): RuleResult;
function applyDayAbility(state: GameState, ctx: RuleContext, ability: AbilityId, actorId: PlayerId, targetIds: PlayerId[]): RuleResult;
function expireDayEffects(state: GameState, ctx: RuleContext): RuleResult;
function __selfCheck(): void;
```

**Deps:** `state/*`, `@/infra/ids`.

**Key decisions**

- The day phase is the **thinnest** rules file (master plan §15.1). Most of
  the work is expiry + a handful of day abilities.
- `enterDay` clears `silence` and `skipDay` effects whose expiry is
  `nextDay`, and applies any `markedForDeath` effects whose schedule hits
  this day (enqueues a `PendingDeath` cause `"ability"` → delegates to
  `deathRules` if a death is due).
- `applyDayAbility` handles the small set of day-phase abilities:
  - **Ghost** `writeClue` → append one character to the ghost's clue record
    (stored on a rule-local state field or effect payload; see §9.5).
  - **Troublemaker** `doubleVote` declaration → flags the current day for two
    rounds (consumed by `votingRules`).
  - **Old Hag** `skipDay` effect takes effect here (target cannot speak/vote/
    be nominated) — though the *effect* was applied at night, its
    *enforcement* is a read by validation, not a day-rule mutation.
- `expireDayEffects` is a pure filter on `state.effects` using
  `selectors.activeEffects` / `isExpired` against `ctx.now`.
- No death pipeline here — day deaths only occur via execution
  (`votingRules`) or `markedForDeath` schedules.

**Self-check:** a fixture with a `nextDay` `silence` effect → after
`enterDay`, the effect is gone from `state.effects`. Plus a Ghost clue
append.

---

### 5.6 `winConditions.ts`

**Exports**

```ts
function check(state: GameState, ctx: RuleContext): GameResult | null;
function evaluateTeam(state: GameState, ctx: RuleContext, team: Team): boolean;
function evaluateIndividual(state: GameState, ctx: RuleContext, playerId: PlayerId): boolean;
const TEAM_WIN_ORDER: readonly Team[];
const INDIVIDUAL_PRIORITY: readonly { roleId: RoleId; check: (state, ctx) => boolean }[];
function __selfCheck(): void;
```

**Deps:** `state/*`, `@/engine/roles/registry` (type only).

**Key decisions**

- `check` implements the resolution order in §17.3. It returns a full
  `GameResult` (winners + individualWinners + reason) or `null` if no win
  condition is met. It does **not** mutate state — the caller (the action
  processor) writes `result` onto state and transitions to `gameOver`.
- **Resolution order** (highest priority first; first match can end the
  game):
  1. **Tanner lynched** → Tanner individual win, game ends immediately. Only
     checked at execution time (the execution step short-circuits here).
  2. **Solo-killer last-standing** (White Wolf, Chupacabra, Sasquatch,
     Bloody Mary) → that player wins, game ends. Evaluated as "only one
     living player and that player holds one of these roles".
  3. **Bogeyman** objective → all players with `hasNightAction` dead (uses
     `RoleFlags.hasNightAction` from `state/role.ts`, already implemented).
     Bogeyman wins, game ends.
  4. **Team wins** in `TEAM_WIN_ORDER` (§17.1):
     - `village` → no living werewolves (via `selectors.livingWerewolves`,
       which already includes converted roles).
     - `werewolf` → living werewolves ≥ living non-werewolves.
     - `vampire` → living vampires > living non-vampires.
     - `cult` → all living players are cult members.
     Multiple team wins can co-occur (rare via conversion); first satisfied
     is recorded, remaining teams still evaluated for co-winner display.
  5. **Neutral overlays** (Hoodlum, Leprechaun, Lone Wolf) — these may
     co-occur with a team win and are added to `individualWinners` without
     ending the game on their own (except Lone Wolf, which is a werewolf-team
     overlay).
- `evaluateTeam` / `evaluateIndividual` are the per-condition primitives,
  exported for unit testing. Each is a pure read.
- `TEAM_WIN_ORDER` and `INDIVIDUAL_PRIORITY` are frozen tuples / readonly
  arrays, documented inline (via the table above) — not magic numbers.
- **No rng, no mutation.** This is the purest rule module.

**Self-check:** a fixture with 2 wolves + 3 villagers → werewolf does NOT win
yet (2 < 3). Remove one villager → werewolf wins (2 ≥ 2). Plus a Tanner-lynch
→ individual win recorded.

---

### 5.7 `specialRules.ts`

**Exports**

```ts
type ConversionKind = "infect" | "convertCult" | "convertVampire" | "cursed" | "wildChild" | "doppelganger" | "drunk";

interface Conversion {
  playerId: PlayerId;
  toRoleId: RoleId;
  kind: ConversionKind;
  reason: string;
}

function applyConversions(state: GameState, ctx: RuleContext, conversions: Conversion[]): RuleResult;
function linkLovers(state: GameState, ctx: RuleContext, a: PlayerId, b: PlayerId): RuleResult;
function amuletPass(state: GameState, ctx: RuleContext, fromId: PlayerId, toId: PlayerId): RuleResult;
function registerDeathHook(kind: DeathHookKind, fn: DeathHook): void;   // see §9.2
function __selfCheck(): void;
```

**Deps:** `state/*`, `deathRules` (type only), `@/infra/ids`.

**Key decisions**

- This file is the **aggregator** for role-specific logic that does not fit
  cleanly in a pipeline: conversions (role/team changes), the Cupid lover
  link, the Amulet of Protection item pass, and the **death-hook registry**.
- **`applyConversions`** is called by `nightRules` *after* death resolution
  (§14.1 step 7). It writes `player.roleId` for each conversion in order.
  Conversions never stack — last-write-wins on `roleId`. The original role
  is preserved on `player.originalRoleId` (already the state convention).
  Each conversion emits a `roleChanged` journal entry.
- **`linkLovers`** records the lover pair. Stored as a pair of `never`-expiry
  effects with kind `"blessed"`? No — lovers are not an `EffectKind`. They
  are stored on a dedicated rule-local structure surfaced onto state. See
  §9.6 for the storage decision (lean: a `lovers: [PlayerId, PlayerId][]`
  field on `state`, added as a schema bump).
- **`amuletPass`** moves the Amulet of Protection between players. The
  Amulet is an item, not a role; stored on `state` (§9.6). If not passed by
  end of day, it is destroyed (`amuletHolder: null`).
- **Death-hook registry**: to avoid a circular import (`deathRules` ←→
  `specialRules`), the death pipeline calls hook functions registered here.
  `specialRules.registerDeathHook` is called once at engine init (by the
  action processor or a `rules/init.ts` if needed) to wire role-specific
  on-death behaviors (Cupid heartbreak, DG copy, etc.) without `deathRules`
  importing `specialRules`. The hooks are plain functions stored in a
  module-local array. This is the one place rules use module-local mutable
  state — it is initialization-only, set once, read during resolution.
  (ponytail: registry array over a DI framework; upgrade to a typed map if
  the hook list grows past ~15 entries.)
- **Drunk** role-remember on night 3: handled here as a scheduled conversion
  that swaps `roleId` from `"drunk"` to the hidden assigned role (stored on
  effect payload at setup).

**Self-check:** a conversion fixture: P7 Cursed attacked by wolves →
`applyConversions` changes `roleId` to `"werewolf"`, journal records it.
Plus a lover-link: both lovers recorded, and when one dies the other is
enqueued (via the death hook).

---

## 6. Pipelines Summary

| Pipeline        | Entry point (called by `actions/processor.ts`) | Phase(s)          | Key deps                     |
| --------------- | ---------------------------------------------- | ----------------- | ---------------------------- |
| Setup           | `setupRules.assignRoles` → `firstNightSetup`  | setup → firstNight | rng, registry                |
| Night           | `nightRules.resolveNight`                      | night → dawn      | deathRules, selectors        |
| Day             | `dayRules.enterDay` → `applyDayAbility`       | day               | selectors                    |
| Voting          | `votingRules.recordVote` → `resolveTally` → `executeOutcome` | voting → execution | deathRules, winConditions, rng |
| Win check       | `winConditions.check`                          | dawn, execution, any | registry, selectors        |
| Death (shared)  | `deathRules.resolveDeaths`                     | dawn, execution   | specialRules hooks           |
| Conversions     | `specialRules.applyConversions`                | dawn (post-death) | registry                     |

The action processor (`actions/processor.ts`, own ticket) orchestrates these
in the order defined by master plan §8.2. Rules do not call each other
across file boundaries except through the explicit deps in §4.

---

## 7. Exit Criteria (Rules slice)

This slice is done when **all** of the following hold:

1. All 7 files implement their spec above; `pnpm typecheck` (`tsc --noEmit`)
   is clean; `pnpm selfcheck` is green.
2. Every rule entry point is a pure function: same `(state, ctx)` → same
   `RuleResult`, no mutation of inputs. Verified by a property-style assert
   in each `__selfCheck` (call twice, deep-equal the journal + serialized
   state).
3. `resolveNight` reproduces the three worked examples in master plan §33.1,
   §33.2, §33.3 (Bodyguard protect, Witch heal + Wolf Cub enraged, Cursed
   conversion) against fixture states.
4. `runDeathPipeline` terminates on the mutual-lover loop (visited-set
   guard) and reproduces §33.4 (Hunter revenge) and §33.6 (Doppelgänger
   copy).
5. `winConditions.check` returns the correct `GameResult` for: village win
   (no wolves), werewolf parity, and Tanner individual win — each in a
   dedicated fixture.
6. `votingRules.resolveTally` handles clear-max, tie-under-`noLynch`, and
   Troublemaker-wasted-on-tie (§33.5).
7. No `Math.random()` or `Date.now()` anywhere in `rules/`. Enforced by a
   grep in the selfcheck script. All entropy flows through `ctx.rng`, and
   the post-call `RngState` is written into the returned state.
8. No file in `rules/` imports from `@/app`, `@/controller`,
   `@/engine/actions`, `@/engine/phases`, `@/engine/events/generator`,
   `@/engine/events/log`, `@/history`, or `@/persistence`. Enforced by grep.
9. Every house-rule branch (`tieBehavior`, `bogeymanTakesOver`,
   `firstNightAllWolvesSeeEachOther`, `revealRoleOnDeath`,
   `allowModeratorKill`) reads from `ctx.config.houseRules` — no hard-coded
   defaults shadowing infra.

---

## 8. Out of Scope / Deferred

Explicitly **not** in this plan:

- **Action types and the reducer** — `engine/actions/types.ts`,
  `actions/processor.ts`, `reducer.ts`. The processor *calls* rules; it is a
  separate ticket.
- **Phase transition logic** — `engine/phases/*`. Rules may set
  `state.turn.phase` as a result, but transition *legality* is validated
  upstream.
- **Validation** — `engine/validation/*`. Target legality, phase checks, and
  rule validation (Pacifist, Village Idiot, one-action-per-night) live there.
  Rules trust validation and do not re-validate.
- **Role catalog entries** — `engine/roles/catalog/*`. One file per role in
  `werewolf_role.md`. The catalog fills `RoleDefinition`s and ability
  handlers consumed by `ctx.registry`; rules reference roles by id/handler,
  never by hard-coded role ids in the pipeline (the one exception is the
  `EffectKind` switch in `nightRules.applyEffect`, which is over *effect
  kinds*, not role ids).
- **Event construction** — `engine/events/generator.ts`. Maps the journal to
  `GameEvent[]`; own ticket.
- **Undo/redo** — `history/undoEngine.ts`. Rules return new state; the undo
  engine snapshots it.
- **Persistence, UI, controller** — out of scope.

**Role coverage phasing:** this plan specifies the *plumbing* for all roles
(the pipelines, effect appliers, death hooks, win evaluators). The actual
per-role ability handlers and `RoleDefinition` data land in
`engine/roles/catalog/*` and are registered incrementally per the master
plan roadmap (Phase 1: Villager/Werewolf/Seer; Phase 2: classic roster;
Phase 3: full catalog). Rules must be correct for the Phase 1 subset at
slice exit (exit criterion #3–#6 use only Phase-1 roles); later phases add
handlers without touching the pipelines.

---

## 9. Open Decisions

Must be resolved before the named file is written:

1. **Journal vs. direct event emission.** Rules return a `JournalEntry[]`
   for the EventGenerator to format (this plan's lean), or rules construct
   `GameEvent[]` directly? Lean: journal. Keeps rules free of audience/
   format concerns and avoids importing `events/generator`. Blocks: all
   rule files (the `RuleResult` shape). — *Settle first.*
2. **Death-hook registry vs. direct import.** `deathRules` needs to invoke
   role-specific on-death logic (Cupid, DG, Wild Child...). Option A: a
   `registerDeathHook` registry in `specialRules.ts`, wired at init (this
   plan's lean — avoids the cycle `deathRules ↔ specialRules`). Option B:
   move the hook list into `deathRules` itself and have `specialRules` only
   hold the data conversions. Lean: A. Blocks: `deathRules.ts`,
   `specialRules.ts`.
3. **Where do nominations / round flags live?** `votingRules` needs a
   nomination list and a "Troublemaker declared double" flag during the
   voting phase. Option A: a `state.turn.step` payload (StepId is already a
   string alias). Option B: new fields on `state` (schema bump). Option C: a
   transient rule-local `WeakMap<GameState, ...>` (ponytail: avoids schema
   growth but breaks serialization — reject). Lean: A, store as a typed
   payload on `turn.step`. Blocks: `votingRules.ts`.
4. **Old-Man global disable flag.** When Old Man is lynched, all special
   abilities are disabled for the rest of the game (§15.4). This needs a
   persistent flag on `state`. Add `state.abilitiesDisabled: boolean` (schema
   bump, default `false`) or represent it as a `never`-expiry effect of a
   new kind? Lean: a state field — it is global game state, not an effect on
   a target. Blocks: `votingRules.ts`, and a tiny `state/gameState.ts`
   addition (coordinated with the state-layer owners).
5. **Lovers / Amulet storage.** The Cupid lover pair and the Amulet holder
   are not `EffectKind`s and have no natural home on the current `GameState`.
   Options: (a) new state fields `lovers: [PlayerId, PlayerId][]` and
   `amuletHolder: PlayerId | null` (schema bump); (b) encode as
   `markedForDeath`-style effects with a new kind. Lean: (a) — these are
   first-class game facts, not transient effects. Blocks: `specialRules.ts`,
   coordinated with `state/gameState.ts`.
6. **`RoleRegistry` interface.** `ctx.registry` must expose at least
   `getRole(id)`, `getTeam(id)`, `getAbilityHandler(id)`,
   `getPassivesFor(trigger)`. The minimal interface rules depend on should
   be pinned here and implemented by `roles/registry.ts` (own ticket). Lean:
   define a `RoleRegistry` interface in `roles/registry.ts` and import as
   type into `rules/_context.ts` (or each file). Blocks: the `RuleContext`
   type, hence every file.
7. **`markedForDeath` schedule encoding.** Tough Guy and Sasquatch both
   schedule delayed deaths. Store the schedule on the effect `payload`
   (`{ dueDay: number, duePhase: Phase }`) and have `dayRules.enterDay`
   check it? Lean: yes. Blocks: `nightRules.ts` (Tough Guy), `dayRules.ts`.
8. **Silenced-vote behavior.** Master plan §34 [P2]: does a Silenced
   player's vote silently no-op or get rejected at validation? This is a
   validation-layer decision, but it affects what `recordVote` assumes.
   Lean: reject at validation with code `voter_silenced`; `recordVote`
   never receives a Silenced voter. Blocks: `votingRules.ts` (non-blocking —
   default to the lean).
9. **Witch + Bodyguard same-target interaction.** Master plan §34 [P2]:
   does Bodyguard protection get "used" when the Witch also heals the same
   target that night? Lean: no — protection only consumes on an actual
   pending death; if Witch heal cancels the death first, protection
   persists. Blocks: `nightRules.applyEffect` (the protect/heal ordering).

---

_End of rules layer plan._

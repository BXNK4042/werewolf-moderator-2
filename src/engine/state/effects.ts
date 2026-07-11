import type { EffectId, PlayerId } from "@/infra/ids";
import type { Phase } from "./phase";
import { EngineError } from "@/infra/logger";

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
  payload: unknown;
}

function createEffect(input: Omit<Effect, "id"> & { id?: EffectId }): Effect {
  if (!input.target || typeof input.target !== "string") {
    throw new EngineError("INVALID_EFFECT", "Effect must have a valid target");
  }

  return {
    id: input.id || "fx_default",
    kind: input.kind,
    source: input.source ?? null,
    target: input.target,
    appliedAt: input.appliedAt,
    expiresAt: input.expiresAt,
    payload: input.payload ?? null
  };
}

function isExpired(effect: Effect, now: { day: number; phase: Phase }): boolean {
  const expiry = effect.expiresAt;

  if ("never" in expiry) return false;
  if ("uses" in expiry) return expiry.uses <= 0;

  if (effect.appliedAt.day > now.day) return false;
  if (effect.appliedAt.day < now.day) {
    if ("at" in expiry) {
      return true;
    }
    return false;
  }

  if ("at" in expiry) {
    if (expiry.at === "nextDawn") {
      return now.phase === "dawn" || now.phase === "day" || now.phase === "voting" || now.phase === "execution";
    }
    if (expiry.at === "nextNight") {
      return now.phase === "night";
    }
    if (expiry.at === "nextDay") {
      return now.phase === "day" || now.phase === "voting" || now.phase === "execution";
    }
  }

  return false;
}

function isConversion(kind: EffectKind): boolean {
  return kind === "infect" || kind === "convertCult" || kind === "convertVampire";
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`effects.ts self-check failed: ${msg}`);
  };

  const effect: Effect = createEffect({
    kind: "protect",
    source: "p1",
    target: "p2",
    appliedAt: { day: 1, phase: "night" },
    expiresAt: { at: "nextDawn" },
    payload: null
  });

  assert(effect.kind === "protect", `Effect kind should be "protect"`);
  assert(effect.source === "p1", `Effect source should be "p1"`);
  assert(effect.target === "p2", `Effect target should be "p2"`);

  assert(!isExpired(effect, { day: 1, phase: "night" }), `Effect should not be expired at same night`);
  assert(isExpired(effect, { day: 1, phase: "dawn" }), `Effect should be expired at dawn`);
  assert(isExpired(effect, { day: 1, phase: "day" }), `Effect should be expired at day`);
  assert(isExpired(effect, { day: 2, phase: "night" }), `Effect should be expired on next day`);

  const usesEffect: Effect = createEffect({
    kind: "voteWeight",
    source: null,
    target: "p1",
    appliedAt: { day: 1, phase: "night" },
    expiresAt: { uses: 2 },
    payload: null
  });

  assert(!isExpired(usesEffect, { day: 1, phase: "night" }), `uses=2 effect should not be expired`);

  const expiredUsesEffect: Effect = createEffect({
    kind: "voteWeight",
    source: null,
    target: "p1",
    appliedAt: { day: 1, phase: "night" },
    expiresAt: { uses: 0 },
    payload: null
  });

  assert(isExpired(expiredUsesEffect, { day: 1, phase: "night" }), `uses=0 effect should be expired`);

  const neverEffect: Effect = createEffect({
    kind: "markedForDeath",
    source: "p1",
    target: "p2",
    appliedAt: { day: 1, phase: "night" },
    expiresAt: { never: true },
    payload: null
  });

  assert(!isExpired(neverEffect, { day: 10, phase: "gameOver" }), `never effect should never expire`);

  assert(isConversion("infect"), `infect should be a conversion effect`);
  assert(isConversion("convertCult"), `convertCult should be a conversion effect`);
  assert(isConversion("convertVampire"), `convertVampire should be a conversion effect`);
  assert(!isConversion("protect"), `protect should not be a conversion effect`);
}

export type { EffectKind, Expiry, Effect };
export { createEffect, isExpired, isConversion, __selfCheck };
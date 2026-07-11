import type { EventId } from "@/infra/ids";
import type { Phase } from "@/engine/state/phase";

type EventKind = 
  | "gameCreated"
  | "roleAssigned"
  | "phaseChanged"
  | "actionStarted"
  | "actionCompleted"
  | "effectApplied"
  | "effectExpired"
  | "playerDied"
  | "voteCast"
  | "gameEnded";

interface GameEvent {
  id: EventId;
  kind: EventKind;
  at: { day: number; phase: Phase };
  data: unknown;
}

export type { EventKind, GameEvent };
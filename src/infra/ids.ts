type GameId = string;
type PlayerId = string;
type EffectId = string;
type EventId = string;

class IdGenerator {
  private gameCounter: number;
  private playerCounter: number;
  private effectCounter: number;
  private eventCounter: number;

  constructor() {
    this.gameCounter = 0;
    this.playerCounter = 0;
    this.effectCounter = 0;
    this.eventCounter = 0;
  }

  game(): GameId {
    return `g_${this.gameCounter++}`;
  }

  player(): PlayerId {
    return `p_${this.playerCounter++}`;
  }

  effect(): EffectId {
    return `fx_${this.effectCounter++}`;
  }

  event(): EventId {
    return `e_${this.eventCounter++}`;
  }

  log(): string {
    return `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export type { GameId, PlayerId, EffectId, EventId };
export { IdGenerator };
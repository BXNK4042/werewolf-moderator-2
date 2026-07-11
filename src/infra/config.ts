type RoleId = string;

interface HouseRules {
  tieBehavior: "noLynch" | "revote" | "random";
  bogeymanTakesOver: boolean;
  firstNightAllWolvesSeeEachOther: boolean;
  revealRoleOnDeath: boolean;
  allowModeratorKill: boolean;
  maxUndoDepth: number;
}

interface GameConfig {
  playerCount: number;
  roleSet: RoleId[];
  seed?: string;
  timers: { day: number; voting: number; night: number };
  houseRules: HouseRules;
}

interface RngState {
  seed: string;
  state: number;
}

export type { RoleId, HouseRules, GameConfig, RngState };
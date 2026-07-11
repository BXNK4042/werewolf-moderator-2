import type { Team } from "./team";

type RoleId = string;
type AbilityId = string;
type PassiveId = string;
type WinConditionId = string;
type ResolutionPriority = number;

interface RoleFlags {
  isWerewolfLike: boolean;
  isInvestigative: boolean;
  hasNightAction: boolean;
  readsAsWerewolf: boolean;
  readsAsVillager: boolean;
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
  setupOnly: boolean;
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`role.ts self-check failed: ${msg}`);
  };

  const role: RoleDefinition = {
    id: "werewolf",
    name: "Werewolf",
    team: "werewolf",
    description: "Kill villagers at night",
    winCondition: "werewolvesOutnumberVillage",
    abilities: ["nightKill"],
    passives: [],
    priority: 10,
    flags: {
      isWerewolfLike: true,
      isInvestigative: false,
      hasNightAction: true,
      readsAsWerewolf: false,
      readsAsVillager: false
    },
    setupOnly: false
  };

  const json = JSON.stringify(role);
  const parsed = JSON.parse(json);
  assert(parsed.id === role.id, `Round-trip should preserve id`);
  assert(parsed.team === role.team, `Round-trip should preserve team`);
  assert(parsed.flags.isWerewolfLike === role.flags.isWerewolfLike, `Round-trip should preserve flags`);
}

export type { RoleId, AbilityId, PassiveId, WinConditionId, ResolutionPriority, RoleFlags, RoleDefinition };
export { __selfCheck };
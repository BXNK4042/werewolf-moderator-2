type Team = "village" | "werewolf" | "vampire" | "cult" | "neutral" | "special";

const TEAMS: readonly Team[] = ["village", "werewolf", "vampire", "cult", "neutral", "special"];

function isTeam(value: unknown): value is Team {
  return typeof value === "string" && TEAMS.includes(value as Team);
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`team.ts self-check failed: ${msg}`);
  };

  for (const team of TEAMS) {
    assert(isTeam(team), `TEAMS member "${team}" should pass isTeam`);
  }

  assert(!isTeam("tanner"), `"tanner" should not pass isTeam`);
  assert(!isTeam(null), `null should not pass isTeam`);
  assert(!isTeam(undefined), `undefined should not pass isTeam`);
}

export type { Team };
export { TEAMS, isTeam, __selfCheck };
interface PlayerMetadata {
  pronouns: string | null;
  color: string | null;
  avatar: string | null;
  notes: string | null;
}

interface GameMetadata {
  name: string;
  createdAt: string;
  updatedAt: string;
  tags: string[] | null;
}

function createGameMetadata(name: string, now?: string): GameMetadata {
  const timestamp = now || "1970-01-01T00:00:00.000Z";
  return {
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    tags: null
  };
}

function __selfCheck(): void {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(`metadata.ts self-check failed: ${msg}`);
  };

  const meta = createGameMetadata("test", "2024-01-01T00:00:00.000Z");
  
  assert(meta.name === "test", `name should be "test"`);
  assert(meta.createdAt === "2024-01-01T00:00:00.000Z", `createdAt should match input`);
  assert(meta.updatedAt === "2024-01-01T00:00:00.000Z", `updatedAt should match input`);
  assert(meta.tags === null, `tags should default to null`);

  const json = JSON.stringify(meta);
  assert(!json.includes("undefined"), `JSON should not contain undefined`);
  assert(!json.includes("function"), `JSON should not contain functions`);

  const parsed = JSON.parse(json);
  assert(parsed.name === meta.name, `Round-trip should preserve name`);
  assert(parsed.createdAt === meta.createdAt, `Round-trip should preserve createdAt`);
}

export type { PlayerMetadata, GameMetadata };
export { createGameMetadata, __selfCheck };
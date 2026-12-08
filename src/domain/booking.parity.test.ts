import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TRANSITIONS } from "./booking";

/** Fails if the TypeScript table and the SQL table ever differ. */
describe("transition table parity with SQL", () => {
  const sql = readFileSync("supabase/migrations/0001_core_schema.sql", "utf8");
  const block = sql.slice(sql.indexOf("insert into booking_transition"));
  const rows = [...block.matchAll(/\('(\w+)', '(\w+)', '(\w+)'\)/g)]
    .map((m) => `${m[1]}>${m[2]}>${m[3]}`).sort();

  it("matches row for row", () => {
    const ts = TRANSITIONS.map(([f, t, r]) => `${f}>${t}>${r}`).sort();
    expect(rows.length).toBeGreaterThan(0);
    expect(ts).toEqual(rows);
  });
});

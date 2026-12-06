import assert from "node:assert/strict";
import test from "node:test";
import { mergeChiefMemory } from "./chief-memory.ts";

test("restoring Chief keeps added memory and fills missing sections", () => {
  const content = "# Memory\n\n## Owner preferences\n- Prefers short updates\n\n## Lessons\n- Keep scope tight\n";
  const merged = mergeChiefMemory(content);
  assert.match(merged, /Prefers short updates/);
  assert.match(merged, /Keep scope tight/);
  assert.match(merged, /## Delegation rules/);
  assert.match(merged, /## Bot notes/);
  // Already present sections are not duplicated.
  assert.equal(mergeChiefMemory(merged), merged);
});

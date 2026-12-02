import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * specs/sticky-model.md#settings: the extension must not write the configuration. The sources
 * never name the settings surface at all; any write attempt would be a call the host stand-ins
 * of index.test.ts do not answer.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("no source names the configuration surface", () => {
  const sources = [
    join(root, "index.ts"),
    ...readdirSync(join(root, "lib"))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
      .toSorted()
      .map((name) => join(root, "lib", name)),
  ];
  for (const source of sources) {
    const text = readFileSync(source, "utf8");
    assert.doesNotMatch(
      text,
      /defaultProvider|defaultModel|settings\.json|setSetting/,
      `${source}: names the configuration surface`,
    );
  }
});

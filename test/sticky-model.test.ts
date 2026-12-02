import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { Api, Model } from "@earendil-works/pi-ai";

import {
  applyStickyState,
  readStickyState,
  readStickyText,
  type StickyHost,
} from "../lib/sticky-model.ts";

/** A fake model the host registry can return; the shape beyond identity is never inspected. */
const fakeModel = { api: "test-api", modelId: "fake-model" } as unknown as Model<Api>;

/** A fake host recording its calls; `setModelOk` decides setModel's result. */
function fakeHost(setModelOk: boolean) {
  const calls: string[] = [];
  const messages: string[] = [];
  const host: StickyHost = {
    findModel(provider: string, modelId: string) {
      calls.push(`find ${provider}/${modelId}`);
      return fakeModel;
    },
    async setModel(model: Model<Api>) {
      assert.equal(model, fakeModel);
      calls.push("setModel");
      return setModelOk;
    },
    setThinkingLevel(level) {
      calls.push(`setThinkingLevel ${level}`);
    },
    notify(message: string) {
      messages.push(message);
    },
  };
  return { host, calls, messages };
}

// specs/sticky-model.md#sticky-state: both entry types are read, the fields relied on verbatim.
test("reads the last model_change and thinking_level_change entries", () => {
  const text = [
    '{"type":"model_change","id":"91bc43d4","parentId":null,"timestamp":"2026-11-26T15:04:12.159Z","provider":"zai","modelId":"glm-5.3-flash"}',
    '{"type":"thinking_level_change","id":"f4d49288","parentId":"91bc43d4","timestamp":"2026-11-26T15:04:12.159Z","thinkingLevel":"high"}',
  ].join("\n");
  assert.deepEqual(readStickyText(text), {
    model: { provider: "zai", modelId: "glm-5.3-flash" },
    thinkingLevel: "high",
  });
});

// specs/sticky-model.md#sticky-state: "last" means the last matching line in file order.
test("the last entry of each type wins", () => {
  const text = [
    '{"type":"model_change","provider":"a","modelId":"old"}',
    '{"type":"thinking_level_change","thinkingLevel":"low"}',
    '{"type":"model_change","provider":"b","modelId":"new"}',
    '{"type":"thinking_level_change","thinkingLevel":"max"}',
  ].join("\n");
  assert.deepEqual(readStickyText(text), {
    model: { provider: "b", modelId: "new" },
    thinkingLevel: "max",
  });
});

// specs/sticky-model.md#sticky-state: any other entry type, an empty line and a line that is
// not valid JSON are ignored.
test("ignores other entry types, empty lines and malformed lines", () => {
  const text = [
    '{"type":"message","role":"user"}',
    "",
    "not json at all",
    '{"type":"model_change","provider":"p","modelId":"m"}',
    "   ",
  ].join("\n");
  assert.deepEqual(readStickyText(text), { model: { provider: "p", modelId: "m" } });
});

// specs/sticky-model.md#sticky-state: an entry whose relied-on fields are missing, of the wrong
// type, or an empty provider/modelId string is not sticky state and is skipped.
test("skips entries without well-formed fields", () => {
  const text = [
    '{"type":"model_change","provider":"p"}',
    '{"type":"model_change","modelId":"m"}',
    '{"type":"model_change","provider":"","modelId":"m"}',
    '{"type":"model_change","provider":7,"modelId":"m"}',
    '{"type":"thinking_level_change"}',
    '{"type":"thinking_level_change","thinkingLevel":42}',
    '{"type":"model_change","provider":"p","modelId":"m"}',
    '{"type":"thinking_level_change","thinkingLevel":"high"}',
  ].join("\n");
  assert.deepEqual(readStickyText(text), {
    model: { provider: "p", modelId: "m" },
    thinkingLevel: "high",
  });
});

// specs/sticky-model.md#sticky-state: both entry types are independent; either may be absent.
test("an empty transcript yields an empty state", () => {
  assert.deepEqual(readStickyText(""), {});
  assert.deepEqual(readStickyText('{"type":"message","role":"assistant"}'), {});
});

// specs/sticky-model.md#reading: a file that cannot be read yields no sticky state, no message.
test("a missing file yields no sticky state", async () => {
  const missing = join(tmpdir(), "pi-dent-sticky-model-missing", "session.jsonl");
  assert.deepEqual(await readStickyState(missing), {});
});

// specs/sticky-model.md#reading: the state comes from the previousSessionFile path only.
test("reads the sticky state from a session file on disk", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pi-dent-sticky-model-read-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "session.jsonl");
  await writeFile(file, '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}\n');
  assert.deepEqual(await readStickyState(file), {
    model: { provider: "zai", modelId: "glm-5.3-flash" },
  });
});

// specs/sticky-model.md#applying: the model is looked up and set, then the thinking level is
// set, in that order.
test("applies model and then thinking level", async () => {
  const { host, calls } = fakeHost(true);
  await applyStickyState(host, {
    model: { provider: "zai", modelId: "glm-5.3-flash" },
    thinkingLevel: "high",
  });
  assert.deepEqual(calls, ["find zai/glm-5.3-flash", "setModel", "setThinkingLevel high"]);
});

// specs/sticky-model.md#applying: when setModel returns false, the extension notifies
// `No auth for <provider>/<modelId>` with severity error.
test("notifies when the model's provider has no working auth", async () => {
  const { host, calls, messages } = fakeHost(false);
  await applyStickyState(host, {
    model: { provider: "zai", modelId: "glm-5.3-flash" },
    thinkingLevel: "high",
  });
  assert.deepEqual(calls, ["find zai/glm-5.3-flash", "setModel", "setThinkingLevel high"]);
  assert.deepEqual(messages, ["No auth for zai/glm-5.3-flash"]);
});

// specs/sticky-model.md#applying: when the registry has no such model, the extension skips the
// model silently; a valid level is still applied.
test("skips an unknown model silently but still applies the level", async () => {
  const { host, calls, messages } = fakeHost(true);
  host.findModel = () => undefined;
  await applyStickyState(host, {
    model: { provider: "gone", modelId: "nope" },
    thinkingLevel: "high",
  });
  assert.deepEqual(calls, ["setThinkingLevel high"]);
  assert.deepEqual(messages, []);
});

// specs/sticky-model.md#applying: any other thinkingLevel value is skipped.
test("skips an invalid thinking level", async () => {
  const { host, calls } = fakeHost(true);
  await applyStickyState(host, { thinkingLevel: "ultra" });
  assert.deepEqual(calls, []);
});

// specs/sticky-model.md#applying: without a sticky model entry, a valid level is still applied
// to the session's default model.
test("applies a thinking level without a model entry", async () => {
  const { host, calls } = fakeHost(true);
  await applyStickyState(host, { thinkingLevel: "max" });
  assert.deepEqual(calls, ["setThinkingLevel max"]);
});

// specs/sticky-model.md#trigger: no sticky state means nothing is changed and nothing shown.
test("an empty state changes nothing", async () => {
  const { host, calls, messages } = fakeHost(true);
  await applyStickyState(host, {});
  assert.deepEqual(calls, []);
  assert.deepEqual(messages, []);
});

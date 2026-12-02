import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";

import piDentStickyModel from "../index.ts";

/** The model a configured registry returns; the shape beyond identity is never inspected. */
const fakeModel = { api: "test-api", modelId: "fake-model" } as unknown as Model<Api>;

interface Harness {
  pi: ExtensionAPI;
  handler(event: { reason: string; previousSessionFile?: string }): Promise<void>;
  setModelCalls: Model<Api>[];
  levels: string[];
  notifications: { message: string; type?: string }[];
  setModelResult(setModelOk: boolean): void;
  registryReturns(model: Model<Api> | undefined): void;
  hasUI(value: boolean): void;
}

/** A host stand-in wiring index.ts against: registry, setters and UI all record. */
function harness(): Harness {
  let sessionStart: ((event: unknown, ctx: unknown) => unknown) | undefined;
  const setModelCalls: Model<Api>[] = [];
  const levels: string[] = [];
  const notifications: { message: string; type?: string }[] = [];
  let setModelOk = true;
  let registry: Model<Api> | undefined = fakeModel;
  let hasUI = true;
  const pi = {
    on(event: string, handler: (event: unknown, ctx: unknown) => unknown) {
      assert.equal(event, "session_start");
      sessionStart = handler;
    },
    async setModel(model: Model<Api>) {
      setModelCalls.push(model);
      return setModelOk;
    },
    setThinkingLevel(level: string) {
      levels.push(level);
    },
  };
  const ctx = {
    get hasUI() {
      return hasUI;
    },
    modelRegistry: {
      find: (_provider: string, _modelId: string) => registry,
    },
    ui: {
      notify(message: string, type?: string) {
        if (type === undefined) {
          notifications.push({ message });
        } else {
          notifications.push({ message, type });
        }
      },
    },
  };
  return {
    pi: pi as unknown as ExtensionAPI,
    handler(event) {
      assert.ok(sessionStart !== undefined, "session_start handler not registered");
      return sessionStart(event, ctx) as Promise<void>;
    },
    setModelCalls,
    levels,
    notifications,
    setModelResult(ok: boolean) {
      setModelOk = ok;
    },
    registryReturns(model) {
      registry = model;
    },
    hasUI(value) {
      hasUI = value;
    },
  };
}

/** Writes a previous session file holding the given JSONL lines. */
async function previousSession(t: TestContext, lines: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pi-dent-sticky-model-index-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "previous.jsonl");
  await writeFile(file, `${lines.join("\n")}\n`);
  return file;
}

// specs/sticky-model.md#trigger: a /new with a previous session file re-applies the sticky
// state through the real wiring: registry lookup, setModel, setThinkingLevel.
test("a new session re-applies model and thinking level", async (t) => {
  const h = harness();
  piDentStickyModel(h.pi);
  const file = await previousSession(t, [
    '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}',
    '{"type":"thinking_level_change","thinkingLevel":"high"}',
  ]);
  await h.handler({ reason: "new", previousSessionFile: file });
  assert.equal(h.setModelCalls.length, 1);
  assert.deepEqual(h.levels, ["high"]);
  assert.deepEqual(h.notifications, []);
});

// specs/sticky-model.md#applying: a false setModel becomes the no-auth error notification.
test("a false setModel notifies the no-auth error", async (t) => {
  const h = harness();
  h.setModelResult(false);
  piDentStickyModel(h.pi);
  const file = await previousSession(t, [
    '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}',
  ]);
  await h.handler({ reason: "new", previousSessionFile: file });
  assert.deepEqual(h.notifications, [{ message: "No auth for zai/glm-5.3-flash", type: "error" }]);
});

// specs/sticky-model.md#trigger: any other reason must not read, change or show anything.
for (const reason of ["startup", "reload", "resume", "fork"]) {
  test(`a ${reason} session start changes nothing`, async (t) => {
    const h = harness();
    piDentStickyModel(h.pi);
    const file = await previousSession(t, [
      '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}',
    ]);
    await h.handler({ reason, previousSessionFile: file });
    assert.deepEqual(h.setModelCalls, []);
    assert.deepEqual(h.levels, []);
    assert.deepEqual(h.notifications, []);
  });
}

// specs/sticky-model.md#trigger: a new start without a previous session file changes nothing.
test("a new session start without a previous session file changes nothing", async () => {
  const h = harness();
  piDentStickyModel(h.pi);
  await h.handler({ reason: "new" });
  assert.deepEqual(h.setModelCalls, []);
  assert.deepEqual(h.levels, []);
  assert.deepEqual(h.notifications, []);
});

// specs/sticky-model.md#reading: a previous file that cannot be read yields no state, no
// message, no throw.
test("a missing previous session file changes nothing", async () => {
  const h = harness();
  piDentStickyModel(h.pi);
  const missing = join(tmpdir(), "pi-dent-sticky-model-index-missing", "previous.jsonl");
  await h.handler({ reason: "new", previousSessionFile: missing });
  assert.deepEqual(h.setModelCalls, []);
  assert.deepEqual(h.levels, []);
  assert.deepEqual(h.notifications, []);
});

// specs/sticky-model.md#applying: an unknown model is skipped silently, the level still applies.
test("an unknown model is skipped, the thinking level still applies", async (t) => {
  const h = harness();
  h.registryReturns(undefined);
  piDentStickyModel(h.pi);
  const file = await previousSession(t, [
    '{"type":"model_change","provider":"gone","modelId":"nope"}',
    '{"type":"thinking_level_change","thinkingLevel":"low"}',
  ]);
  await h.handler({ reason: "new", previousSessionFile: file });
  assert.deepEqual(h.setModelCalls, []);
  assert.deepEqual(h.levels, ["low"]);
  assert.deepEqual(h.notifications, []);
});

// specs/sticky-model.md#applying: without a UI the notification is dropped, the applied state
// stays.
test("without a UI the no-auth notification is dropped", async (t) => {
  const h = harness();
  h.setModelResult(false);
  h.hasUI(false);
  piDentStickyModel(h.pi);
  const file = await previousSession(t, [
    '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}',
  ]);
  await h.handler({ reason: "new", previousSessionFile: file });
  assert.deepEqual(h.notifications, []);
  assert.equal(h.setModelCalls.length, 1);
});

// specs/sticky-model.md#applying: the model handed to setModel is the registry's answer.
test("setModel receives the model the registry returned", async (t) => {
  const h = harness();
  piDentStickyModel(h.pi);
  const file = await previousSession(t, [
    '{"type":"model_change","provider":"zai","modelId":"glm-5.3-flash"}',
  ]);
  await h.handler({ reason: "new", previousSessionFile: file });
  assert.equal(h.setModelCalls[0], fakeModel);
});

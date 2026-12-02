/**
 * End-to-end: sticky model across /new, through the real pi runtime in RPC mode.
 *
 * 1. Start pi with only this extension loaded, sessions in a temp dir.
 * 2. In session 1: switch model and thinking level (recorded as model_change /
 *    thinking_level_change entries), then send a prompt so pi persists the session.
 * 3. Run new_session: the extension must reapply both in session 2.
 * 4. Assert get_state and session 2's JSONL agree.
 *
 * Needs the pi CLI and working provider auth; run with `pnpm test:e2e`.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = "/Users/dralban68/src/pi-dent-sticky-model";
const sessionDir = mkdtempSync(join(tmpdir(), "pi-dent-sticky-model-e2e-"));
const stderr = [];
const child = spawn(
  "pi",
  [
    "--mode",
    "rpc",
    "-ne",
    "-e",
    repo,
    "--session-dir",
    sessionDir,
    "--no-mcp",
    "--no-skills",
    "--no-prompt-templates",
    "--no-context-files",
  ],
  { stdio: ["pipe", "pipe", "pipe"] },
);

const pending = new Map();
let nextId = 0;
let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (line === "") continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    const resolve = pending.get(message.id);
    if (resolve !== undefined) {
      pending.delete(message.id);
      resolve(message);
    }
  }
});
child.stderr.on("data", (chunk) => stderr.push(String(chunk)));
child.on("exit", (code) => {
  for (const resolve of pending.values()) resolve({ type: "exit", code });
  pending.clear();
});

const fail = (message) => {
  console.error(`e2e FAIL: ${message}`);
  if (stderr.length > 0) console.error(`[pi stderr]\n${stderr.join("")}`);
  child.kill("SIGKILL");
  rmSync(sessionDir, { recursive: true, force: true });
  process.exit(1);
};

const rpc = (request) =>
  new Promise((resolve, reject) => {
    const id = `e2e-${nextId++}`;
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${request.type}`)), 90000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    child.stdin.write(`${JSON.stringify({ ...request, id })}\n`);
  });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", resolve);
  });
  await sleep(3000);

  const state1 = await rpc({ type: "get_state" });
  if (state1.command !== "get_state" || !state1.success)
    fail(`get_state: ${JSON.stringify(state1)}`);
  const defaultModel = state1.data.model;
  console.log(
    `session 1 default: ${defaultModel.provider}/${defaultModel.id} thinking=${state1.data.thinkingLevel}`,
  );

  // Switch to a model different from the default; both providers have working auth.
  const target =
    defaultModel.provider === "anthropic"
      ? { provider: "zai", modelId: "glm-5.3-flash" }
      : { provider: "anthropic", modelId: "claude-haiku-4-5" };
  const setModel = await rpc({
    type: "set_model",
    provider: target.provider,
    modelId: target.modelId,
  });
  if (!setModel.success) fail(`set_model failed: ${JSON.stringify(setModel)}`);
  const setLevel = await rpc({ type: "set_thinking_level", level: "low" });
  if (!setLevel.success) fail(`set_thinking_level failed: ${JSON.stringify(setLevel)}`);

  // Persist session 1: an unpersisted session has no file, so /new has no previousSessionFile.
  const prompt = await rpc({ type: "prompt", message: "Reply with exactly: OK" });
  if (!prompt.success) fail(`prompt rejected: ${JSON.stringify(prompt)}`);
  for (let attempt = 0; attempt < 60; attempt++) {
    await sleep(1000);
    const last = await rpc({ type: "get_last_assistant_text" });
    if (last.success && typeof last.data === "string" && last.data.trim() !== "") break;
    if (last.success && last.data && last.data.text) break;
  }
  const files = readdirSync(sessionDir).filter((name) => name.endsWith(".jsonl"));
  if (files.length !== 1) fail(`expected session 1 persisted, found: ${files.join(", ")}`);
  console.log(`session 1 persisted: ${files[0]}`);

  const newSession = await rpc({ type: "new_session" });
  if (!newSession.success || newSession.data.cancelled) {
    fail(`new_session failed: ${JSON.stringify(newSession)}`);
  }

  const state2 = await rpc({ type: "get_state" });
  const model2 = state2.data.model;
  console.log(
    `session 2 after /new: ${model2.provider}/${model2.id} thinking=${state2.data.thinkingLevel}`,
  );

  if (model2.provider !== target.provider || model2.id !== target.modelId) {
    fail(`model did not stick: got ${model2.provider}/${model2.id}`);
  }
  if (state2.data.thinkingLevel !== "low") {
    fail(`thinking level did not stick: got ${state2.data.thinkingLevel}`);
  }

  // The host records the re-applied state in session 2's file, once a prompt persists it.
  const prompt2 = await rpc({ type: "prompt", message: "Reply with exactly: OK" });
  if (!prompt2.success) fail(`prompt rejected: ${JSON.stringify(prompt2)}`);
  for (let attempt = 0; attempt < 60; attempt++) {
    await sleep(1000);
    const last = await rpc({ type: "get_last_assistant_text" });
    if (last.success && typeof last.data === "string" && last.data.trim() !== "") break;
    if (last.success && last.data && last.data.text) break;
  }
  const files2 = readdirSync(sessionDir)
    .filter((name) => name.endsWith(".jsonl"))
    .toSorted();
  if (files2.length !== 2) fail(`expected 2 session files, found: ${files2.join(", ")}`);
  const lines = readFileSync(join(sessionDir, files2[1]), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
  const modelChange = lines.filter((entry) => entry.type === "model_change").at(-1);
  const levelChange = lines.filter((entry) => entry.type === "thinking_level_change").at(-1);
  if (
    !modelChange ||
    modelChange.provider !== target.provider ||
    modelChange.modelId !== target.modelId
  ) {
    fail(`session 2 file has no matching model_change: ${JSON.stringify(modelChange)}`);
  }
  if (!levelChange || levelChange.thinkingLevel !== "low") {
    fail(`session 2 file has no matching thinking_level_change: ${JSON.stringify(levelChange)}`);
  }

  console.log(`e2e PASS: /new kept ${target.provider}/${target.modelId} at thinking level low`);
  child.kill("SIGKILL");
  rmSync(sessionDir, { recursive: true, force: true });
  process.exit(0);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

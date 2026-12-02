/**
 * Reading and applying a previous session's sticky state — see specs/sticky-model.md.
 *
 * `readStickyState` parses the previous session file; `applyStickyState` drives the host API
 * through the `StickyHost` seam, which index.ts wires to pi.
 */

import { readFile } from "node:fs/promises";

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Api, Model } from "@earendil-works/pi-ai";

/** The model a previous session last switched to (specs/sticky-model.md#sticky-state). */
export interface StickyModel {
  provider: string;
  modelId: string;
}

/** The sticky state of a previous session; each part stands alone (specs/sticky-model.md#sticky-state). */
export interface StickyState {
  model?: StickyModel;
  thinkingLevel?: string;
}

/** The host surface applying needs; index.ts wires it to the real pi API (specs/sticky-model.md#applying). */
export interface StickyHost {
  findModel(provider: string, modelId: string): Model<Api> | undefined;
  setModel(model: Model<Api>): Promise<boolean>;
  setThinkingLevel(level: ThinkingLevel): void;
  notify(message: string): void;
}

/** A thinking level a session may set; the host clamps it to the model's capabilities. */
function isThinkingLevel(level: string): level is ThinkingLevel {
  switch (level) {
    case "off":
    case "minimal":
    case "low":
    case "medium":
    case "high":
    case "xhigh":
    case "max":
      return true;
    default:
      return false;
  }
}

// specs/sticky-model.md#reading: an unreadable file yields no sticky state, no message; the
// session start must never see a throw from this read.
export async function readStickyState(sessionFile: string): Promise<StickyState> {
  let text: string;
  try {
    text = await readFile(sessionFile, "utf8");
  } catch {
    return {};
  }
  return readStickyText(text);
}

/** Reads the sticky state out of JSONL transcript text; exported for tests. */
export function readStickyText(text: string): StickyState {
  const state: StickyState = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    let entry: unknown;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isRecord(entry)) continue;
    const model = modelChange(entry);
    if (model !== undefined) {
      state.model = model;
      continue;
    }
    const level = thinkingLevelChange(entry);
    if (level !== undefined) state.thinkingLevel = level;
  }
  return state;
}

// specs/sticky-model.md#applying: the model first (registry lookup, setModel, the no-auth
// message on false), then a valid thinking level, so the host clamps it to that model.
export async function applyStickyState(host: StickyHost, state: StickyState): Promise<void> {
  const model = state.model;
  if (model !== undefined) {
    const found = host.findModel(model.provider, model.modelId);
    if (found !== undefined && !(await host.setModel(found))) {
      host.notify(`No auth for ${model.provider}/${model.modelId}`);
    }
  }
  const level = state.thinkingLevel;
  if (level !== undefined && isThinkingLevel(level)) host.setThinkingLevel(level);
}

/** The `model_change` entry's fields, or undefined when the entry is not sticky state. */
function modelChange(entry: Record<string, unknown>): StickyModel | undefined {
  if (entry.type !== "model_change") return undefined;
  const { provider, modelId } = entry;
  if (typeof provider !== "string" || provider === "") return undefined;
  if (typeof modelId !== "string" || modelId === "") return undefined;
  return { provider, modelId };
}

/** The `thinking_level_change` entry's level, or undefined when the entry is not sticky state. */
function thinkingLevelChange(entry: Record<string, unknown>): string | undefined {
  if (entry.type !== "thinking_level_change") return undefined;
  const { thinkingLevel } = entry;
  if (typeof thinkingLevel !== "string") return undefined;
  return thinkingLevel;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

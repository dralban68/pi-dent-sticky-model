/**
 * pi-dent-sticky-model - see specs/sticky-model.md.
 *
 * Wiring only: reading and applying live in lib/sticky-model.ts, through the StickyHost seam.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { applyStickyState, readStickyState, type StickyHost } from "./lib/sticky-model.ts";

export default function piDentStickyModel(pi: ExtensionAPI): void {
  // specs/sticky-model.md#trigger: only a /new with a previous session file acts.
  pi.on("session_start", async (event, ctx) => {
    if (event.reason !== "new") return;
    const previousSessionFile = event.previousSessionFile;
    if (previousSessionFile === undefined || previousSessionFile === "") return;
    const state = await readStickyState(previousSessionFile);
    await applyStickyState(stickyHost(pi, ctx), state);
  });
}

/** The real host surface: the session context's registry and UI, and pi's model setters. */
function stickyHost(pi: ExtensionAPI, ctx: ExtensionContext): StickyHost {
  return {
    findModel: (provider, modelId) => ctx.modelRegistry.find(provider, modelId),
    setModel: (model) => pi.setModel(model),
    setThinkingLevel: (level) => pi.setThinkingLevel(level),
    notify: (message) => {
      if (ctx.hasUI) ctx.ui.notify(message, "error");
    },
  };
}

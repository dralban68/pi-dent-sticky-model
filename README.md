# pi-dent-sticky-model

A pi extension that keeps the previous session's model and thinking level across `/new`: instead
of falling back to the startup default, the new session reuses what the previous session last
switched to. `defaultProvider`/`defaultModel` are never written. pi-dent bundles it through its
`pi.extensions`.

Published to npm as [`pi-dent-sticky-model`](https://www.npmjs.com/package/pi-dent-sticky-model).

## Behaviour

- Acts only on a session start with reason `new` that carries a previous session file
  (`startup`, `reload`, `resume` and `fork` are untouched).
- Reads the last `model_change` and last `thinking_level_change` entries from the previous
  session's JSONL transcript and re-applies them.
- Notifies `No auth for <provider>/<modelId>` when the model's provider has no working
  authentication; an unknown model is skipped silently.
- Details: [specs/sticky-model.md](specs/sticky-model.md).

> Note (non-normative): verified end-to-end with e2e/rpc-new-session.mjs.

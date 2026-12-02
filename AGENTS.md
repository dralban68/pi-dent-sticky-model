# pi-dent-sticky-model

A pi extension that keeps the previous session's model and thinking level across `/new` instead of falling back to the startup default. pi-dent bundles it through its `pi.extensions`.

This repository follows the dev repo standard.

## Read first

| Document                                  | Holds, and when to read it                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| `specs/AGENTS.md`                         | The spec list and this repository's spec conventions — read before any spec     |
| pi-dent-agent `docs/pi-extension-repo.md` | The pinned pi release, loading and running — read before touching the toolchain |

## Commands

```sh
pnpm check        # the done-set: typecheck, lint, fmt:check, test
pnpm test
pnpm test:e2e     # end-to-end: /new keeps model + thinking level, via pi RPC; needs pi and auth
pnpm typecheck
pnpm lint
pnpm fmt          # rewrites files, Markdown included
pnpm fmt:check
pi -ne -e ./      # run pi with only this extension loaded
```

## Rules

- `index.ts` is wiring only; reading and applying live in `lib/`.
- The extension only reads session files and never writes settings:
  [sticky-model.md, settings](specs/sticky-model.md#settings).
- No tracked file holds an absolute home path or the user's name, except the publishing fields of
  `package.json`; write `<absolute path of …>`.
- No runtime dependencies: the extension only uses the host's API. `dependencies` stays empty.
- Published to npm, so package.json is not private.

# pi-dent-sticky-model

A pi extension that keeps the previous session's model and thinking level across `/new` instead of
falling back to the startup default. pi-dent bundles it through its `pi.extensions`.

This repository follows the dev repo standard.

## Read first

| Document                                  | Holds, and when to read it                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `specs/AGENTS.md`                         | The spec list and this repository's spec conventions — read before any spec                                        |
| pi-dent-agent `docs/pi-extension-repo.md` | The pinned pi release, loading, local links — read before touching the toolchain or `package.json`                 |
| pi-dent-agent `docs/development.md`       | How UI extensions load, the surfaces they get, how releases publish — read before touching `index.ts` or releasing |

## Commands

```sh
pnpm check        # the done-set: typecheck, lint, fmt:check, test
pnpm test
pnpm test:e2e     # end-to-end: /new keeps model and thinking level, via pi RPC; needs pi and auth
pnpm typecheck
pnpm lint
pnpm fmt          # rewrites files, Markdown included
pnpm fmt:check
pi -ne -e ./      # run pi with only this extension loaded
```

## Rules

- `index.ts` is wiring only; reading and applying live in `lib/sticky-model.ts` behind the
  `StickyHost` seam, which `index.ts` wires to the real pi API — keep the seam's shape stable for
  `test/index.test.ts`.
- The extension reads session files, never writes them, and never writes the configuration
  ([sticky-model.md, settings](specs/sticky-model.md#settings)).
- Normative user-visible text is exactly as the spec says it: `No auth for <provider>/<modelId>`
  ([sticky-model.md, applying](specs/sticky-model.md#applying)).
- No runtime dependencies: `dependencies` stays empty; the host supplies the peer packages.
- Commit no absolute home path or user name: write `<absolute path of …>`. Only `package.json`'s
  publishing fields name the owner's account.
- Published to npm, so package.json is not private: the one accepted dev audit finding.
  pi-dent-agent bundles this package at an exact version — after a release, bump the consumer.
- Releases publish only from CI: every push to `main` runs the publish workflow, which publishes
  via npm OIDC trusted publishing, bumps the patch version when package.json's version is already
  on npm, and commits that bump back to `main`. Never publish from a checkout.

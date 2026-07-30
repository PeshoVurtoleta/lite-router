---
name: next-session-xpeer
description: lite-router X-PEER shipped (v1.0.1, uncommitted); next session is LR1 (v1.1.0)
metadata:
  type: project
---

**X-PEER is DONE** in the working tree (v1.0.1), not yet committed. Delivered:
- `@zakkster/lite-signal` moved from `dependencies` to `peerDependencies` +
  `devDependencies`, floor `^1.1.0`, ceiling `<2.0.0`. Lockfile shows it
  `dev: true`, no `dependencies`. Matches `@zakkster/lite-persist`.
- Release furniture: `CHANGELOG.md` (Keep-a-Changelog, in `files[]`), `VERSION`
  const exported from `RouterCore.js` + barrel + `.d.ts` (three-place sync).
- `test/peer.test.js` — install-shape test. Loads lite-signal twice via distinct
  ESM query strings (`?copy=a`/`?copy=b`) to build two graphs in one process:
  cross-graph effect stays at 1 run (the freeze), same-graph control hits 2; plus
  a deduped-install router test and a manifest-shape assertion. All 41 tests green
  (`npm run test:gc`); bench zero-alloc holds (-0.009 B/nav, 16x surgical);
  `npm pack --dry-run` includes CHANGELOG.md. README install block updated to
  install both packages. All changes additive -> hash parity on every function.

**Next session = LR1 (v1.1.0)**, write-side ergonomics. See `ROADMAP.md` section
LR1: setQuery(patch,{replace}) + unchanged-URL decision (LR-04), queryObject() +
URLSearchParams-trap docs (LR-01), template-literal typed param inference
(.d.ts only), configure({url}) + relocate `_resetRouter` to a `./testing` subpath
(LR-03), basePath. Then LR2 (hash mode + beforeNavigate), LR3 (bench v3 + torture
+ LR-02 paramCache invariant doc).

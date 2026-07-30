# Changelog

All notable changes to `@zakkster/lite-router` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] — 2026-07-31

Manifest correction. No behaviour change, no routing API change; existing 1.0.0
callers continue to work without modification.

### Changed

- **`@zakkster/lite-signal` is now a peer dependency, not a runtime dependency.**
  A signal graph is module-instance state: two copies of lite-signal are two
  independent reactive graphs, and a signal from one does not drive an effect
  from the other. As a transitive `dependencies` entry, the day lite-signal
  ships a `2.0.0` a consumer could silently end up with a second copy — every
  trunk signal and every `queryParam` would freeze at its initial value with no
  error and no warning. Declaring it a peer guarantees the consumer's single
  graph is the one the router writes to. Also added to `devDependencies` so the
  test suite still resolves. This matches `@zakkster/lite-persist`.
- Peer range widened to `^1.1.0` (was `^1.1.2` as a dependency): the router only
  uses `signal()` and `computed()`, present since early 1.1. Ceiling `<2.0.0`.

### Added

- **`VERSION`** export — the package version as a string constant, in three-place
  sync with `package.json` and this changelog.
- `CHANGELOG.md`, now shipped in the published tarball (`files[]`).
- **Install-shape test** (`test/peer.test.js`) — constructs two independent
  lite-signal graphs and asserts a cross-graph effect never re-runs while a
  same-graph one does, then asserts the router shares the app's single graph on
  a correct (deduped) install. The peer finding, made executable.

## [1.0.0] — 2026-05-24

Initial release.

### Added

- Trunk signals mirroring the URL: `pathname`, `hash`, and a parsed `query`
  (`Computed<URLSearchParams>`).
- `queryParam(key)` — a memoized per-key computed; propagation stops at the key,
  so a `?sort` reader does not wake when only `?page` moves.
- `route(pattern)` — compiles `'/users/:id'`-style patterns into a matcher
  computed returning a params object or `null`.
- `navigate(to, { replace })` with `navigate.back()` / `navigate.forward()`.
- `interceptLinks(root)` — opt-in same-origin `<a>` click delegation.
- SSR / no-DOM safe: importing the module never throws without a `window`.

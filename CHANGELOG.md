# Changelog

All notable changes to `@zakkster/lite-router` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-07-31

Write-side ergonomics, sub-path hosting, an SSR seam, and typed params. Additive
and backward-compatible: every 1.0 caller keeps working. One behaviour change —
a duplicate navigation is now a no-op (see Changed).

### Added

- **`setQuery(patch, { replace })`** — surgical query writes that preserve every
  untouched key. `null`/`undefined` deletes a key; everything else is
  stringified. The write-side mirror of `queryParam`.
- **`queryObject()`** — a plain-object snapshot of the query string, the escape
  hatch for `query()`'s `URLSearchParams` (which does not spread or serialize).
  Allocates per call; collapses duplicate keys to the last value.
- **`configure({ basePath, url })`** — startup-time configuration, locking on the
  first navigation. `basePath` is stripped from `pathname` on read and prepended
  by `navigate` on write (GitHub Pages / iframe sub-path hosting). `url` seeds a
  full URL with no `window` for SSR/tests (throws in the browser).
- **Typed route params** — a string-literal pattern now infers its params object
  type (`route('/users/:id')` → `Computed<{ id: string } | null>`), matching the
  README pattern table including the `:name.json` trim. Pure `.d.ts`, zero
  runtime bytes; a non-literal `string` pattern falls back to
  `Record<string, string>`.
- **`@zakkster/lite-router/testing`** subpath exporting `_resetRouter`, moved off
  the main barrel (it was `@internal` yet publicly exported — now it is neither
  on the barrel nor in the root `.d.ts`).
- **Fuzz / torture suite** (`test/torture.test.js`) — seeded pattern & matcher
  fuzz against a naive reference matcher, malformed percent-encoding fuzz,
  interleaved navigate/popstate/hashchange event-storm convergence, the
  `queryParam` cache-growth invariant (linear, then fail-closed at the registry
  ceiling), and a pinning matrix for the surprising-but-correct edges (literal
  `*`, greedy adjacent params, `:name.json`, empty segments).

### Changed

- **Navigating to the URL the router already shows is now a no-op** — no
  duplicate history entry, no graph work. Two identical `navigate('/x')` calls
  therefore leave one history entry, not two (the back button moves in one
  press). This is the only observable behaviour change from 1.0.
- **`navigate` fails closed with no `window`** instead of throwing a
  `ReferenceError` — the whole module is now no-DOM safe to *call*, not only to
  import. `navigate.back()`/`navigate.forward()` are likewise inert with no DOM.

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

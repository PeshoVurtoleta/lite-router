# Changelog

All notable changes to `@zakkster/lite-router` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] — 2026-07-31

The discipline pass. No new API and no behaviour change — this release hardens
and proves what 1.2 shipped, and documents the patterns people actually build
with. Every 1.2 caller keeps working unchanged.

### Added

- **Hash-mode torture suite** (`test/torture-hash.test.js`) — the mode-sensitive
  pressures (pattern & matcher fuzz, malformed percent-encoding fuzz, and the
  interleaved navigate/popstate/hashchange event storm) now run against the
  **hash** sync layer too, fuzzing from the same seeds through the same reference
  oracle as the history-mode suite (`test/helpers/torture-kit.js`). The storm
  stresses the three-way split of a single `#` into route, query, and inner
  fragment; a pathname reader is proven to stay asleep through query- and
  fragment-only churn under the storm.
- **Bench protocol v3** (`bench/bench.js`) — every run is stamped with machine
  provenance (CPU, cores, memory, Node, router and lite-signal versions, ISO
  date). Throughput is reported as the **median over 7 repetitions with the
  inter-quartile spread**, flagged when a sample is noisy, instead of a single
  timing. `bench/bench-results.json` is protocol-conformant, with a
  `machines[]` slot for a second machine's run.
- **Surgical scaling curve** — the surgical-update benchmark now sweeps
  `K = 1, 8, 16, 50, 100` independent widgets and records the wake-up ratio at
  each, showing the advantage scales ~linearly with the widget count
  (1x -> ~99x). This is the plot behind the "~Nx fewer re-runs" claim.
- **Recipe cookbook** in the README — route-driven views (integrating with
  `@zakkster/lite-signal-dom`), lazy view loading via dynamic `import()` inside a
  route effect, and auth-gate / unsaved-changes patterns via `beforeNavigate`.

### Documented

- **`queryParam` keys must be statically enumerable** is now stated as a contract
  in the README, with the executable consequence spelled out: an unbounded set of
  dynamic keys does not leak silently — it fails closed with a `CapacityError`
  at the reactive registry ceiling (the invariant already tested since 1.1).

## [1.2.0] — 2026-07-31

Run everywhere the demos run. A hash-mode sync layer, a single navigation
guard, and a multi-valued query reader. Additive and backward-compatible: the
default mode is unchanged History, and every 1.1 caller keeps working.

### Added

- **`configure({ mode: 'hash' })`** — the whole route + query surface lives
  after `#` (`#/users/42?sort=desc`), driven by `hashchange` with no history
  rewrites, so routing works from `file://`, static hosts with no rewrite rules,
  and sandboxed iframes. The public signal API is identical; only the sync layer
  differs, and the full test suite runs in both modes. The one semantic
  divergence: the `hash` trunk signal becomes the *fragment-within-the-fragment*
  (a second `#` inside the route — `#/a?b=c#section` → hash `#section`).
  `basePath` is inert in hash mode (the base lives before the `#`).
- **`beforeNavigate(fn)`** — a single synchronous navigation guard (or `null` to
  clear; returns a teardown). Runs on the programmatic path (`navigate`,
  `setQuery`, `interceptLinks`) before the URL changes: return `false` to cancel,
  a string to redirect (via `replace`), or anything else to proceed. A
  same-target redirect proceeds (so the "send everything to `/login`" pattern
  terminates); a genuine ping-pong redirect fails closed with a loop error.
  Browser Back/Forward is observed, never cancelled. A throwing guard aborts and
  propagates without wedging the router. Deliberately one slot, not a middleware
  pipeline.
- **`queryParamAll(key)`** — the multi-valued sibling of `queryParam` for
  repeated keys (`?tag=a&tag=b` → `['a', 'b']`), memoized per key with a
  length + element-wise equality so an unrelated key change — or a re-navigation
  with identical values — wakes no subscriber, despite `getAll()` returning a
  fresh array each time. Returns a shared frozen `[]` when absent; value order is
  significant.
- **Dual-mode test battery** (`test/dualmode.test.js`) running the whole
  public-API surface in both `history` and `hash` mode, plus `test/lr2.test.js`
  pinning the hash-mode semantics, the guard's cancel/redirect/proceed/throw/loop
  behaviour, and `queryParamAll`'s surgical propagation.
- **`example/demo.html`** now runs in hash mode directly from `file://` (import
  map, no server), exercising a route param, `queryParamAll`, and a
  `beforeNavigate` guard live.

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

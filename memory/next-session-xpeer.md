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

X-PEER is now PUBLISHED (v1.0.1 on npm).

**Next session = LR1 (v1.1.0), TORTURE-FIRST shape** (user decision 2026-07-31):
write the stress/torture suite against the shipped v1.0.x surface FIRST, fix the
gaps it names, THEN build LR1 features on the hardened base. One release, v1.1.0.

PHASE 1 = DONE (uncommitted, 2026-07-31). test/torture.test.js (14 tests,
seeded/deterministic) + SSR fix in RouterCore.navigate/back/forward (guard
`typeof window`, fail closed instead of ReferenceError). 55/55 green x2,
zero-alloc holds (-0.009 B/nav, 16.0x surgical), source change isolated to
navigate/back/forward so hash parity holds elsewhere. Discovery: default
lite-signal registry hard-caps at 1024 nodes and FAILS CLOSED (CapacityError) -
so unbounded queryParam keys throw rather than leak (LR-02 made executable).
Not yet version-bumped; folds into v1.1.0 with phase 2.

PHASE 1 tasks (all delivered):
- Pattern/matcher fuzz vs a naive segment-split reference matcher (seeded).
- Percent-encoding fuzz: malformed escapes never throw, always yield a string.
- Event-storm ordering: interleaved popstate/hashchange/navigate converge to
  location truth, no torn state.
- queryParam cache-growth invariant: N distinct keys -> N nodes (LR-02 doc),
  repeated keys -> constant. Pins "keys must be statically enumerable".
- Edge-case pinning matrix (all VERIFIED 2026-07-31):
  * navigate() with no window THROWS raw ReferenceError <- REAL fail-closed gap;
    module claims SSR-safe. FIX in phase 1 (guard), full SSR semantics via
    configure({url}) in phase 2.
  * route('/files/*') is a LITERAL star (only exact '*' is catch-all) - lock+doc.
  * route('/:a-:b') vs /foo-bar-baz -> {a:'foo-bar',b:'baz'} greedy - pin.
  * route('/f/:n.json') vs /f/a.b.json -> {n:'a.b'} - pin.
  * /a/:id vs /a// (empty segment) -> null - pin.

PHASE 2 = DONE (uncommitted, 2026-07-31). Full LR1 shipped as v1.1.0. User
answered all four design forks with the recommended option: LR-04 = no-op on
unchanged URL; queryObject = ship + allocate-per-read; _resetRouter = move to
./testing subpath; scope = full LR1.
Delivered:
- setQuery(patch,{replace}) - surgical query writes (null/undefined deletes,
  else String()); queryObject() - fresh {} snapshot per call.
- navigate() unchanged-URL no-op (compares app-relative `to` to
  pathname()+rawQuery()+hash()); LR-04 duplicate-history fixed.
- configure({basePath,url}) - basePath strip/prepend + SSR virtual-location
  seed; locks on first navigate() (late configure throws). New module state:
  basePath/virtual/locked, readLocation()/stripBase()/addBase() (all with a
  no-alloc fast lane when basePath is '').
- Typed route params in index.d.ts (template-literal ParamKeys + TrimParam for
  :name.json; non-literal string -> Record<string,string>). Validated with
  ephemeral `npx typescript@5.6 tsc --strict` (exit 0, @ts-expect-error fired).
- _resetRouter moved off main barrel to ./testing (testing.js + testing.d.ts +
  package.json exports "./testing" + files[]). Existing tests still import it
  from ../src/RouterCore.js (unchanged).
- Docs: README URLSearchParams-trap callout (LR-01) + full new-API section;
  llms.txt updated; CHANGELOG [1.1.0]; VERSION const -> 1.1.0 (three-place sync).
Gates: 74/74 tests green x2 (deterministic), retained 0.003 B/nav (zero-alloc
holds), 16.0x surgical, npm pack includes testing.*+CHANGELOG (no test files),
no "Karadjov". ASCII-only source (escaped éµ in torture VALUE_CHARS;
em-dash/box-drawing match committed style). NOT committed.

LR1 v1.1.0 is now PUBLISHED on npm.

LR2 = DONE (uncommitted, 2026-07-31). Full LR2 shipped as v1.2.0. User answered
three forks with recommended options: guard scope = navigate() only (popstate
observed not cancelled); queryParamAll = ship with custom equals; scope = full
LR2. Additive + backward-compatible (default mode unchanged history).
Delivered:
- configure({mode:'hash'}) - route+query surface after # (#/users/42?sort=desc),
  hashchange-driven. New RouterCore state `mode`; parseHashFragment() +
  mode-aware readLocation()/navigate()/configure(). Hash-within-hash pinned:
  #/a?b=c#section -> pathname /a, query b=c, hash #section. basePath inert in
  hash mode (frag never carries base). SSR seed via configure({url}) takes the
  fragment in hash mode.
- beforeNavigate(fn|null) -> teardown. One sync slot on the programmatic path
  (navigate/setQuery/interceptLinks): false cancels, string redirects (replace),
  else proceeds. Same-target redirect proceeds (auth pattern terminates);
  ping-pong fails closed (MAX_REDIRECTS=10 'redirect loop'). Throwing guard
  aborts+propagates, router not wedged (guard runs before any mutation).
  popstate/hashchange observed, never cancelled.
- queryParamAll(key) -> Computed<string[]>, own paramAllCache + arraysEqual
  (length+element) via computed(fn,{equals}) which lite-signal supports. Shared
  frozen EMPTY_LIST when absent; order significant; same fail-closed contract.
- Tests: test/dualmode.test.js (11 shared assertions x2 modes) + test/lr2.test.js
  (22: hash semantics, guard cancel/redirect/proceed/throw/loop/teardown,
  queryParamAll surgical/oracle). dom.js helper gained push/replace counters
  (__counts/__resetCounts) for LR-04. Both new test files PURE ASCII.
- example/demo.html (NEW) - hash mode from file:// via import map (maps bare
  specifiers to ../index.js + ../node_modules/.../Signal.js). VERIFIED live in
  browser pane: routing + guard + queryParamAll all work. NOT in files[]
  (repo-only; import map paths don't resolve in an installed pkg).
- index.js/index.d.ts: +queryParamAll +beforeNavigate +mode on ConfigureOptions.
  README + llms.txt: mode/hash section, guard, queryParamAll, hash-within-hash,
  test count 37->118. CHANGELOG [1.2.0]; VERSION 1.2.0 (three-place sync).
Gates: 118/118 x2 deterministic, retained -0.010 B/nav (zero-alloc holds),
16.0x surgical, tsc --strict exit 0 (3 @ts-expect-error fired), npm pack 12
files (testing.*+CHANGELOG, no tests/demo), no "Karadjov", (c) Shinikchiev.

LR2 v1.2.0 is now PUBLISHED on npm (2026-07-31).

Provenance closed (2026-07-31): commits 1.0.1/1.1.0/1.2.0 were already on origin;
added annotated tags v1.0.1/v1.1.0/v1.2.0 + a docs commit (ROADMAP.md + memory)
and pushed --follow-tags. ROADMAP.md (merged 3-package roadmap) now tracked.

LR3 = DONE (uncommitted working tree, 2026-07-31). Built as v1.3.0. No new API,
no behaviour change - the discipline/proof pass. Delivered:
- test/helpers/torture-kit.js - extracted PRNG + refMatch oracle + generators;
  torture.test.js refactored to import them (history-mode suite unchanged).
- test/torture-hash.test.js (7 tests, PURE ASCII) - pattern fuzz, percent-encode
  fuzz, and the navigate/popstate/hashchange event STORM re-run against the HASH
  sync layer, same seeds + same oracle. Storm stresses the 3-way split of one '#'
  into route/query/inner-fragment; pathname reader proven asleep through query-/
  fragment-only churn. All green first try - hash layer survived fuzz, no bugs.
- bench/bench.js rewritten to protocol v3 (PURE ASCII, was '-' not the old box):
  machine provenance (CPU/cores/mem/node/router+lite-signal ver/ISO date), median
  of 7 reps + IQR spread flag (>15%), and surgical SCALING CURVE K=1/8/16/50/100
  -> 1.0x/8.0x/16.0x/49.8x/99.0x. bench-results.json protocol:3 w/ machines[]
  slot for a 2nd machine (Intel box pending - only M4 Pro run stamped so far).
- README: Recipes section (route-driven views + lite-signal-dom, lazy import()
  w/ monotonic token, beforeNavigate auth/unsaved-changes); bench section ->
  M4 Pro protocol-v3 numbers + scaling-curve table + mermaid; test count 118->125;
  fuzz/torture coverage row; queryParam static-enumerability contract already
  stated at API ref. llms.txt: perf block -> v3 + curve, fuzz "both modes",
  guards/lazy-views note. CHANGELOG [1.3.0]; VERSION 1.3.0 (three-place sync).
Gates: 125/125 x2 deterministic, retained -0.011 B/nav (zero-alloc holds),
IQR ~1.2%, tsc --strict exit 0 (3 @ts-expect-error fired), npm pack 12 files
(no tests/bench/demo), no "Karadjov", (c) Shinikchiev.

LR3 v1.3.0 is now PUBLISHED on npm (2026-08-02); commit 0828812 "1.3.0;".
Catalog card written: ~/LiteCatalog/catalog/lite-router.md + _index.md line.
PROVENANCE GAP: v1.3.0 git TAG is MISSING (tags stop at v1.2.0). Close with
`git tag -a v1.3.0 0828812 -m "lite-router v1.3.0" && git push --follow-tags`.

TWO-MACHINE BENCH (2026-08-02, UNCOMMITTED): bench/bench.js reworked from
clobber-on-write to MERGE. Artifact source of truth is now machines[] = one FULL
run object per box {key,provenance,throughput,alloc,surgicalCurve}, key =
"cpu | platform/arch"; a run replaces its own key + appends new boxes (drops
legacy string entries). Added section 4 = cross-machine GATE: surgical RATIOS
must agree within RATIO_TOL_PCT=1% (liteWakeups is hardware-independent);
throughput may differ. results = {protocol:3, generated, machines, agreement}.
gate reads 'pending-second-machine' until a 2nd box runs. M4 Pro re-stamped in
new format (1.44M/2.71M navs/s, -0.011 B/nav, curve 1/8/16/49.8/99). 125/125
tests still pass; bench.js pure ASCII. UNCOMMITTED (bench/ is not in files[], so
NO version bump / republish needed - infra for the next release's gate).
USER ACTION PENDING: run `npm run bench` on the Intel box (git pull, npm ci,
npm run bench) -> appends the Intel entry, gate flips to PASS/FAIL.

REMAINING ROADMAP (post-1.3.0): (a) tag v1.3.0 (git tag -a v1.3.0 0828812); (b)
two-machine bench -- Intel run pending (above); (c) DOGFOODING gate -- route
REFORGE/RESEAM through lite-router (highest-signal next move); (d) cross-package
SD1 (lite-signal-dom disposer) + SG1 (lite-signal-gsap quickTo) per ROADMAP.md.

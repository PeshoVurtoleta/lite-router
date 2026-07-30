import { signal, computed } from '@zakkster/lite-signal';

/** Package version. Kept in three-place sync with package.json and CHANGELOG.md. */
export const VERSION = '1.0.1';

// ─────────────────────────────────────────────────────────
//  TRUNK SIGNALS
//  These read directly from the browser on initialization.
//  SSR / Node-safe: when there is no `window`, we seed sane
//  defaults so importing the module never throws.
// ─────────────────────────────────────────────────────────

const loc =
    typeof window !== 'undefined'
        ? window.location
        : { pathname: '/', hash: '', search: '' };

/** Trunk signal mirroring `window.location.pathname`. */
export const pathname = signal(loc.pathname);

/** Trunk signal mirroring `window.location.hash` (includes the leading `#`). */
export const hash = signal(loc.hash);

/** Trunk signal mirroring `window.location.search` (the raw `?a=b` string). */
const rawQuery = signal(loc.search);

// ─────────────────────────────────────────────────────────
//  DERIVED QUERY SIGNALS
// ─────────────────────────────────────────────────────────

/**
 * Parsed view of the current query string. Re-evaluates only when the literal
 * query string changes (lite-signal drops no-op `.set()` writes via `Object.is`).
 */
export const query = computed(() => new URLSearchParams(rawQuery()));

// Memoize per-key computeds. Without this, calling `queryParam('page')` in N
// views would mint N independent graph nodes all subscribed to `query` — a
// slow leak that only shows up under a profiler. One node per key, shared.
const paramCache = new Map();

/**
 * A computed for a single query parameter. Propagation stops at this node when
 * the specific key is unchanged, even if other params in the string moved — so
 * a widget reading `?sort` does not re-run when only `?page` changes.
 *
 * @param {string} key e.g. `'sort'`, `'page'`
 * @returns {() => (string | null)} computed read returning the value or `null`
 */
export function queryParam(key) {
    let c = paramCache.get(key);
    if (c === undefined) {
        c = computed(() => query().get(key));
        paramCache.set(key, c);
    }
    return c;
}

// ─────────────────────────────────────────────────────────
//  EVENT SYNC (the "glue" between the browser and the graph)
// ─────────────────────────────────────────────────────────

/**
 * Pull the browser's current URL into the trunk signals. lite-signal's
 * `Object.is` equality check automatically drops any field that didn't move,
 * so a `popstate` that only changed the hash propagates to `hash` alone.
 */
function syncSignals() {
    pathname.set(window.location.pathname);
    hash.set(window.location.hash);
    rawQuery.set(window.location.search);
}

let listening = false;

function attach() {
    if (listening || typeof window === 'undefined') return;
    window.addEventListener('popstate', syncSignals);
    window.addEventListener('hashchange', syncSignals);
    listening = true;
}

function detach() {
    if (!listening || typeof window === 'undefined') return;
    window.removeEventListener('popstate', syncSignals);
    window.removeEventListener('hashchange', syncSignals);
    listening = false;
}

// Auto-attach on import: zero setup ceremony for the consumer.
attach();

// ─────────────────────────────────────────────────────────
//  PROGRAMMATIC NAVIGATION
// ─────────────────────────────────────────────────────────

/**
 * Navigate programmatically. `pushState`/`replaceState` do not emit `popstate`
 * natively, so we sync the graph by hand right after.
 *
 * @param {string} to The target path/URL, e.g. `'/users/42?tab=bio'`.
 * @param {{ replace?: boolean }} [options] `replace: true` swaps the current
 *        history entry instead of pushing a new one.
 */
export function navigate(to, options) {
    // No default-object allocation: read the flag directly.
    if (options && options.replace) {
        window.history.replaceState(null, '', to);
    } else {
        window.history.pushState(null, '', to);
    }
    syncSignals();
}

/** Go back one entry in session history. */
navigate.back = () => window.history.back();

/** Go forward one entry in session history. */
navigate.forward = () => window.history.forward();

/**
 * Reset the module to its initial state: clears the `queryParam` cache, resets
 * the trunk signals to `'/'` / `''` / `''`, and re-binds the window listeners.
 * Strictly a test-isolation utility (lite-signal's default registry is a
 * process-wide singleton, so test files that import these signals share them).
 * Safe to call repeatedly; the router remains live afterwards.
 *
 * @internal
 */
export function _resetRouter() {
    detach();
    paramCache.clear();
    pathname.set('/');
    hash.set('');
    rawQuery.set('');
    attach();
}

import { signal, computed } from '@zakkster/lite-signal';

/** Package version. Kept in three-place sync with package.json and CHANGELOG.md. */
export const VERSION = '1.1.0';

// ─────────────────────────────────────────────────────────
//  CONFIG (opt-in; all default to the zero-ceremony behaviour)
// ─────────────────────────────────────────────────────────
//  `basePath`  prefix stripped from `pathname` on read, prepended on write.
//  `virtual`   an in-memory location for no-DOM (SSR/test) mode.
//  `locked`    arms on the first navigation; `configure()` throws afterwards.

let basePath = '';
let virtual = null; // { pathname, search, hash } when no window is present
let locked = false;

const hasWindow = () => typeof window !== 'undefined';

/** The source of URL truth: the real window, or the virtual store, or root. */
function readLocation() {
    if (hasWindow()) return window.location;
    if (virtual) return virtual;
    return { pathname: '/', search: '', hash: '' };
}

/** Normalise a base prefix: leading slash, no trailing slash, `/` and `''` -> `''`. */
function normalizeBasePath(b) {
    if (!b || b === '/') return '';
    const s = b.charCodeAt(0) === 47 /* '/' */ ? b : '/' + b;
    return s.charCodeAt(s.length - 1) === 47 ? s.slice(0, -1) : s;
}

/** Strip `basePath` from a raw pathname. No-op (and zero-alloc) when unset. */
function stripBase(p) {
    if (!basePath) return p; // hot-path fast lane
    if (p === basePath) return '/';
    if (p.startsWith(basePath) && p.charCodeAt(basePath.length) === 47) {
        return p.slice(basePath.length);
    }
    return p; // path is outside the base; leave it untouched
}

/** Prepend `basePath` to an app-relative target. No-op (and zero-alloc) when unset. */
function addBase(to) {
    if (!basePath) return to; // hot-path fast lane
    return to.charCodeAt(0) === 47 ? basePath + to : to;
}

// ─────────────────────────────────────────────────────────
//  TRUNK SIGNALS
//  These read directly from the URL on initialization.
//  SSR / Node-safe: with no `window` and no `configure({ url })`,
//  we seed sane defaults so importing the module never throws.
// ─────────────────────────────────────────────────────────

const loc = readLocation();

/** Trunk signal mirroring `window.location.pathname` (with `basePath` stripped). */
export const pathname = signal(stripBase(loc.pathname));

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
 * Keys must be statically enumerable: each distinct key mints one cached
 * computed for the life of the module (the default lite-signal registry is
 * capped, so an unbounded set of dynamic keys fails closed with a
 * `CapacityError` rather than leaking silently).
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

/**
 * A plain-object snapshot of the current query string, e.g. `{ sort: 'asc' }`.
 * Convenience escape hatch for `query()`'s `URLSearchParams` (which does not
 * spread, `JSON.stringify`, or destructure). Allocates a fresh object on every
 * call and collapses duplicate keys to the last value — read `queryParam(key)`
 * on hot paths and `query().getAll(key)` for multi-valued keys.
 *
 * @returns {Record<string, string>}
 */
export function queryObject() {
    return Object.fromEntries(query());
}

// ─────────────────────────────────────────────────────────
//  EVENT SYNC (the "glue" between the browser and the graph)
// ─────────────────────────────────────────────────────────

/**
 * Pull the current URL into the trunk signals. lite-signal's `Object.is`
 * equality check automatically drops any field that didn't move, so a
 * `popstate` that only changed the hash propagates to `hash` alone.
 */
function syncSignals() {
    const l = readLocation();
    pathname.set(stripBase(l.pathname));
    hash.set(l.hash);
    rawQuery.set(l.search);
}

let listening = false;

function attach() {
    if (listening || !hasWindow()) return;
    window.addEventListener('popstate', syncSignals);
    window.addEventListener('hashchange', syncSignals);
    listening = true;
}

function detach() {
    if (!listening || !hasWindow()) return;
    window.removeEventListener('popstate', syncSignals);
    window.removeEventListener('hashchange', syncSignals);
    listening = false;
}

// Auto-attach on import: zero setup ceremony for the consumer.
attach();

// ─────────────────────────────────────────────────────────
//  CONFIGURATION
// ─────────────────────────────────────────────────────────

/**
 * Configure the router. Must be called before the first `navigate()` — the
 * router locks on first navigation and a later `configure()` throws, so this is
 * a startup-time seam, not a runtime toggle.
 *
 *   - `basePath`: a URL prefix (e.g. `'/app'`) stripped from the `pathname`
 *     signal on read and prepended by `navigate` on write. For sub-path hosting
 *     (GitHub Pages, iframe embeds).
 *   - `url`: seed the full URL in a no-DOM (SSR/test) environment. Throws in the
 *     browser, where `window.location` is the source of truth.
 *
 * @param {{ basePath?: string, url?: string }} [options]
 */
export function configure(options) {
    if (locked) {
        throw new Error('lite-router: configure() must be called before the first navigation');
    }
    if (options == null) return;
    if (typeof options.basePath === 'string') {
        basePath = normalizeBasePath(options.basePath);
    }
    if (typeof options.url === 'string') {
        if (hasWindow()) {
            throw new Error(
                'lite-router: configure({ url }) is a no-DOM/SSR seam; a real window already drives the URL'
            );
        }
        const u = new URL(options.url, 'https://ssr.invalid');
        virtual = { pathname: u.pathname, search: u.search, hash: u.hash };
    }
    // Re-derive the trunk signals from the new configuration.
    syncSignals();
}

// ─────────────────────────────────────────────────────────
//  PROGRAMMATIC NAVIGATION
// ─────────────────────────────────────────────────────────

/**
 * Navigate programmatically. `pushState`/`replaceState` do not emit `popstate`
 * natively, so we sync the graph by hand right after.
 *
 * Navigating to the URL the router already shows is a **no-op**: no history
 * entry, no graph work. Two identical `navigate('/x')` calls therefore leave a
 * single history entry, not two. Fails closed (no-op) with no `window`.
 *
 * @param {string} to The target path/URL, e.g. `'/users/42?tab=bio'`.
 * @param {{ replace?: boolean }} [options] `replace: true` swaps the current
 *        history entry instead of pushing a new one.
 */
export function navigate(to, options) {
    locked = true;
    if (typeof window === 'undefined' && !virtual) return; // fail closed in SSR

    // Unchanged-URL no-op (LR-04): compare the app-relative target against the
    // app-relative URL we already hold in the trunk signals. Cheap, and it
    // collapses duplicate navigations to a single history entry.
    if (to === pathname() + rawQuery() + hash()) return;

    const target = addBase(to);
    if (hasWindow()) {
        // No default-object allocation: read the flag directly.
        if (options && options.replace) {
            window.history.replaceState(null, '', target);
        } else {
            window.history.pushState(null, '', target);
        }
    } else {
        const u = new URL(target, 'https://ssr.invalid');
        virtual = { pathname: u.pathname, search: u.search, hash: u.hash };
    }
    syncSignals();
}

/** Go back one entry in session history. No-op with no DOM. */
navigate.back = () => {
    if (typeof window !== 'undefined') window.history.back();
};

/** Go forward one entry in session history. No-op with no DOM. */
navigate.forward = () => {
    if (typeof window !== 'undefined') window.history.forward();
};

/**
 * Surgically write query parameters, preserving every key not named in `patch`.
 * A `null`/`undefined` value deletes its key; everything else is stringified.
 * One `URLSearchParams` build and one navigation per call — cold path
 * (navigation frequency, not frame frequency). The write-side mirror of
 * `queryParam`. Respects `{ replace }` and the unchanged-URL no-op.
 *
 * @param {Record<string, unknown>} patch keys to set (value) or delete (null)
 * @param {{ replace?: boolean }} [options]
 */
export function setQuery(patch, options) {
    const params = new URLSearchParams(rawQuery());
    for (const key in patch) {
        const v = patch[key];
        if (v === null || v === undefined) params.delete(key);
        else params.set(key, String(v));
    }
    const qs = params.toString();
    navigate(pathname() + (qs ? '?' + qs : '') + hash(), options);
}

/**
 * Reset the module to its initial state: clears the `queryParam` cache and all
 * configuration (`basePath`, virtual URL, the navigation lock), resets the
 * trunk signals to `'/'` / `''` / `''`, and re-binds the window listeners.
 * Strictly a test-isolation utility (lite-signal's default registry is a
 * process-wide singleton, so test files that import these signals share them).
 * Safe to call repeatedly; the router remains live afterwards.
 *
 * Exported from the `@zakkster/lite-router/testing` subpath, not the main
 * barrel.
 *
 * @internal
 */
export function _resetRouter() {
    detach();
    paramCache.clear();
    basePath = '';
    virtual = null;
    locked = false;
    pathname.set('/');
    hash.set('');
    rawQuery.set('');
    attach();
}

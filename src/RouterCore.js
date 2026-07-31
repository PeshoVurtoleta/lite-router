import { signal, computed } from '@zakkster/lite-signal';

/** Package version. Kept in three-place sync with package.json and CHANGELOG.md. */
export const VERSION = '1.3.0';

// ─────────────────────────────────────────────────────────
//  CONFIG (opt-in; all default to the zero-ceremony behaviour)
// ─────────────────────────────────────────────────────────
//  `mode`      'history' (default) or 'hash'. Only the sync layer differs.
//  `basePath`  prefix stripped from `pathname` on read, prepended on write
//              (history mode only; inert in hash mode).
//  `virtual`   an in-memory location for no-DOM (SSR/test) mode.
//  `locked`    arms on the first navigation; `configure()` throws afterwards.

let mode = 'history';
let basePath = '';
let virtual = null; // { pathname, search, hash } when no window is present
let locked = false;

const hasWindow = () => typeof window !== 'undefined';

/**
 * Parse a URL fragment (the part after `#` in hash mode) into an app-relative
 * `{ pathname, search, hash }`. The fragment itself may carry an inner `#`:
 * `#/users/42?sort=desc#section` -> pathname `/users/42`, search `?sort=desc`,
 * hash `#section`. Always yields a leading-slash pathname.
 */
function parseHashFragment(raw) {
    let frag = raw.charCodeAt(0) === 35 /* '#' */ ? raw.slice(1) : raw;
    if (frag === '') frag = '/';
    else if (frag.charCodeAt(0) !== 47 /* '/' */) frag = '/' + frag;
    const u = new URL(frag, 'https://hash.invalid');
    return { pathname: u.pathname, search: u.search, hash: u.hash };
}

/** The source of URL truth: real window, virtual store, or root — per mode. */
function readLocation() {
    if (mode === 'hash') {
        if (hasWindow()) return parseHashFragment(window.location.hash);
        if (virtual) return virtual;
        return { pathname: '/', search: '', hash: '' };
    }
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

/**
 * Strip `basePath` from a raw pathname. No-op (and zero-alloc) when unset, and
 * naturally inert in hash mode (the fragment never carries the base prefix).
 */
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

/** Ensure an app-relative target has a leading slash (hash-mode fragment shape). */
function withSlash(to) {
    return to.charCodeAt(0) === 47 ? to : '/' + to;
}

// ─────────────────────────────────────────────────────────
//  TRUNK SIGNALS
//  These read directly from the URL on initialization.
//  SSR / Node-safe: with no `window` and no `configure({ url })`,
//  we seed sane defaults so importing the module never throws.
// ─────────────────────────────────────────────────────────

const loc = readLocation();

/** Trunk signal mirroring the current pathname (with `basePath` stripped). */
export const pathname = signal(stripBase(loc.pathname));

/**
 * Trunk signal mirroring the current fragment. In history mode this is
 * `location.hash`. In hash mode the app URL lives after the first `#`, so this
 * is the *inner* fragment — a second `#` inside the route (`#/a?b=c#section`
 * -> `#section`).
 */
export const hash = signal(loc.hash);

/** Trunk signal mirroring the raw query string (the `?a=b` part). */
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

// Multi-value per-key computeds. Kept in their own cache and given an
// array-aware equality so an unrelated key change never wakes them: a fresh
// `getAll()` array is a new identity every navigation, which would defeat the
// default `Object.is` gate and re-run every subscriber on every navigation.
const paramAllCache = new Map();

/** Shared empty result so an absent key returns a stable identity. */
const EMPTY_LIST = Object.freeze([]);

/** Length + element-wise equality; the gate that keeps `queryParamAll` surgical. */
function arraysEqual(a, b) {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * The multi-valued sibling of `queryParam`: all values for a repeated key
 * (`?tag=a&tag=b` -> `['a', 'b']`), as a memoized computed. Returns a shared
 * frozen `[]` when the key is absent. A custom length+element equality keeps
 * propagation surgical — a change to an unrelated key does not wake it, and two
 * navigations that leave this key's values untouched propagate nothing.
 *
 * Same static-enumerability contract as `queryParam` (one cached node per key;
 * unbounded dynamic keys fail closed with a `CapacityError`).
 *
 * @param {string} key e.g. `'tag'`, `'id'`
 * @returns {() => string[]} computed read returning the value array (never null)
 */
export function queryParamAll(key) {
    let c = paramAllCache.get(key);
    if (c === undefined) {
        c = computed(() => {
            const all = query().getAll(key);
            return all.length === 0 ? EMPTY_LIST : all;
        }, { equals: arraysEqual });
        paramAllCache.set(key, c);
    }
    return c;
}

/**
 * A plain-object snapshot of the current query string, e.g. `{ sort: 'asc' }`.
 * Convenience escape hatch for `query()`'s `URLSearchParams` (which does not
 * spread, `JSON.stringify`, or destructure). Allocates a fresh object on every
 * call and collapses duplicate keys to the last value — read `queryParam(key)`
 * on hot paths and `queryParamAll(key)` for multi-valued keys.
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
    // Both listeners in both modes: history mode is popstate-driven, hash mode
    // is hashchange-driven, and back/forward can fire either — syncSignals is
    // idempotent, so binding both is correct and cheaper than branching.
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
//  NAVIGATION GUARD (a single synchronous slot)
// ─────────────────────────────────────────────────────────

let guard = null;

/**
 * Install a single synchronous navigation guard, or clear it with `null`. The
 * guard runs on the programmatic-navigation path only — `navigate`, `setQuery`,
 * and `interceptLinks` — *before* the URL changes:
 *
 *   - return `false` to cancel (no history entry, no graph work);
 *   - return a string to redirect to it (via `replace`, so the cancelled target
 *     leaves no history entry);
 *   - return anything else (`undefined`) to proceed.
 *
 * This is deliberately *one* slot, not a middleware pipeline: covers
 * unsaved-changes prompts and auth redirects without inventing ordering
 * semantics. Browser Back/Forward (`popstate`/`hashchange`) is observed, never
 * cancelled — the URL has already changed by the time the event fires. A guard
 * that throws aborts the navigation and propagates the error, leaving the router
 * fully usable for the next call.
 *
 * @param {((to: string) => boolean | string | void) | null} fn
 * @returns {() => void} teardown that clears this guard if it is still current
 */
export function beforeNavigate(fn) {
    guard = typeof fn === 'function' ? fn : null;
    const installed = guard;
    return () => { if (guard === installed) guard = null; };
}

// Redirect-loop backstop: a guard that ping-pongs (`/a` -> `/b` -> `/a`) would
// recurse forever. A same-target redirect is already collapsed (see navigate),
// which handles the common auth case; this catches the pathological one.
let redirectDepth = 0;
const MAX_REDIRECTS = 10;

// ─────────────────────────────────────────────────────────
//  CONFIGURATION
// ─────────────────────────────────────────────────────────

/**
 * Configure the router. Must be called before the first `navigate()` — the
 * router locks on first navigation and a later `configure()` throws, so this is
 * a startup-time seam, not a runtime toggle.
 *
 *   - `mode`: `'history'` (default) or `'hash'`. In hash mode the whole route +
 *     query surface lives after `#` (`#/users/42?sort=desc`); the public signal
 *     API is identical, only the sync layer differs.
 *   - `basePath`: a URL prefix (e.g. `'/app'`) stripped from the `pathname`
 *     signal on read and prepended by `navigate` on write. History mode only
 *     (inert in hash mode, where the base lives before the `#`).
 *   - `url`: seed the full URL in a no-DOM (SSR/test) environment. Throws in the
 *     browser, where `window.location` is the source of truth. In hash mode the
 *     fragment (the part after the first `#`) is taken as the app URL.
 *
 * @param {{ mode?: 'history' | 'hash', basePath?: string, url?: string }} [options]
 */
export function configure(options) {
    if (locked) {
        throw new Error('lite-router: configure() must be called before the first navigation');
    }
    if (options == null) return;
    if (options.mode === 'hash' || options.mode === 'history') {
        mode = options.mode;
    }
    if (typeof options.basePath === 'string') {
        basePath = normalizeBasePath(options.basePath);
    }
    if (typeof options.url === 'string') {
        if (hasWindow()) {
            throw new Error(
                'lite-router: configure({ url }) is a no-DOM/SSR seam; a real window already drives the URL'
            );
        }
        if (mode === 'hash') {
            const i = options.url.indexOf('#');
            virtual = parseHashFragment(i >= 0 ? options.url.slice(i) : options.url);
        } else {
            const u = new URL(options.url, 'https://ssr.invalid');
            virtual = { pathname: u.pathname, search: u.search, hash: u.hash };
        }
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
 * A `beforeNavigate` guard, if installed, runs first and may cancel or redirect.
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

    // beforeNavigate guard (programmatic path only). Runs before any mutation,
    // so a throwing guard leaves the router untouched and simply propagates.
    if (guard !== null) {
        const verdict = guard(to);
        if (verdict === false) return;
        if (typeof verdict === 'string' && verdict !== to) {
            if (redirectDepth >= MAX_REDIRECTS) {
                redirectDepth = 0;
                throw new Error('lite-router: beforeNavigate redirect loop');
            }
            redirectDepth++;
            try {
                navigate(verdict, { replace: true });
            } finally {
                redirectDepth--;
            }
            return;
        }
        // `false` cancels, a redirect recurses; anything else (including a
        // same-target string) falls through and proceeds.
    }

    // Unchanged-URL no-op (LR-04): compare the app-relative target against the
    // app-relative URL we already hold in the trunk signals. Cheap, and it
    // collapses duplicate navigations to a single history entry.
    if (to === pathname() + rawQuery() + hash()) return;

    if (mode === 'hash') {
        const target = '#' + withSlash(to);
        if (hasWindow()) {
            if (options && options.replace) {
                window.history.replaceState(null, '', target);
            } else {
                window.history.pushState(null, '', target);
            }
        } else {
            virtual = parseHashFragment(target);
        }
    } else {
        const target = addBase(to);
        if (hasWindow()) {
            if (options && options.replace) {
                window.history.replaceState(null, '', target);
            } else {
                window.history.pushState(null, '', target);
            }
        } else {
            const u = new URL(target, 'https://ssr.invalid');
            virtual = { pathname: u.pathname, search: u.search, hash: u.hash };
        }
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
 * `queryParam`. Respects `{ replace }`, the unchanged-URL no-op, and any
 * installed `beforeNavigate` guard.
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
 * Reset the module to its initial state: clears the `queryParam` caches, the
 * navigation guard, and all configuration (`mode`, `basePath`, virtual URL, the
 * navigation lock), resets the trunk signals to `'/'` / `''` / `''`, and
 * re-binds the window listeners. Strictly a test-isolation utility (lite-signal's
 * default registry is a process-wide singleton, so test files that import these
 * signals share them). Safe to call repeatedly; the router remains live
 * afterwards.
 *
 * Exported from the `@zakkster/lite-router/testing` subpath, not the main
 * barrel.
 *
 * @internal
 */
export function _resetRouter() {
    detach();
    paramCache.clear();
    paramAllCache.clear();
    guard = null;
    redirectDepth = 0;
    mode = 'history';
    basePath = '';
    virtual = null;
    locked = false;
    pathname.set('/');
    hash.set('');
    rawQuery.set('');
    attach();
}

/**
 * @zakkster/lite-router
 * Zero-GC, sub-2KB SPA router for the lite-signal ecosystem.
 *
 * URL state (pathname, hash, query) is exposed as reactive reads. A "signal"
 * here is the lite-signal read function: call it to get the value (and, in a
 * tracking context, to subscribe); `.peek()` reads without subscribing.
 */

/** Package version, in three-place sync with package.json and CHANGELOG.md. */
export const VERSION: string;

/** A writable lite-signal: call to read, `.set` to write, `.peek` to read untracked. */
export interface Signal<T> {
    (): T;
    set(value: T): void;
    peek(): T;
    update(fn: (prev: T) => T): void;
}

/** A read-only derived lite-signal: call to read, `.peek` to read untracked. */
export interface Computed<T> {
    (): T;
    peek(): T;
}

/** Trunk signal mirroring `window.location.pathname`. */
export const pathname: Signal<string>;

/** Trunk signal mirroring `window.location.hash` (includes the leading `#`). */
export const hash: Signal<string>;

/** Parsed view of the current query string. Re-derives only when it changes. */
export const query: Computed<URLSearchParams>;

/**
 * A memoized computed for a single query parameter. Calling with the same key
 * returns the same node; the read returns the value or `null` when absent.
 * Propagation stops here when the specific key is unchanged — a `?sort` reader
 * does not wake when only `?page` moves.
 *
 * @param key e.g. `'sort'`, `'page'`
 */
export function queryParam(key: string): Computed<string | null>;

/**
 * The multi-valued sibling of {@link queryParam}: all values for a repeated key
 * (`?tag=a&tag=b` → `['a', 'b']`), as a memoized computed. Returns a shared
 * frozen `[]` when the key is absent. A length + element-wise equality keeps
 * propagation surgical — an unrelated key change does not wake it. Same
 * static-enumerability contract as {@link queryParam}.
 *
 * @param key e.g. `'tag'`, `'id'`
 */
export function queryParamAll(key: string): Computed<string[]>;

/**
 * A plain-object snapshot of the current query string. Convenience escape hatch
 * for `query()` (a `URLSearchParams` does not spread, `JSON.stringify`, or
 * destructure). Allocates a fresh object per call and collapses duplicate keys
 * to their last value — prefer `queryParam(key)` on hot paths.
 */
export function queryObject(): Record<string, string>;

// ─── typed route params ────────────────────────────────────────────────────
// Pure type-level inference over the pattern literal; zero runtime bytes. Trims
// each captured `:name` to its leading word run, matching the runtime matcher
// `:([a-zA-Z0-9_]+)` (so `/files/:name.json` infers the key `name`).

/** Trim a captured param token at the first non-word delimiter (`.`, `-`). */
type TrimParam<P extends string> = P extends `${infer H}.${string}`
    ? TrimParam<H>
    : P extends `${infer H}-${string}`
      ? TrimParam<H>
      : P;

/** Union of `:param` names in a pattern literal. */
type ParamKeys<S extends string> = S extends `${string}:${infer P}/${infer Rest}`
    ? TrimParam<P> | ParamKeys<`/${Rest}`>
    : S extends `${string}:${infer P}`
      ? TrimParam<P>
      : never;

/** Params object inferred from a pattern literal (`{}` when it has none). */
type RouteParams<S extends string> = [ParamKeys<S>] extends [never]
    ? Record<string, never>
    : { [K in ParamKeys<S>]: string };

/**
 * Compile a pattern into a matcher computed. The read returns a params object
 * when the current `pathname` matches, or `null` otherwise. Literal characters
 * are matched literally (regex-escaped); a single trailing slash is optional.
 *
 * A string literal pattern infers its params precisely:
 *   `route('/users/:id')` -> `Computed<{ id: string } | null>`
 *   `route('*')`          -> `Computed<{} | null>`
 * A non-literal `string` pattern falls back to `Record<string, string>`.
 *
 * @param pattern e.g. `'/users/:id'`, `'/files/:name.json'`, or `'*'` (catch-all)
 */
export function route<S extends string>(
    pattern: S
): Computed<(string extends S ? Record<string, string> : RouteParams<S>) | null>;

export interface NavigateOptions {
    /** Replace the current history entry instead of pushing a new one. */
    replace?: boolean;
}

export interface Navigate {
    /**
     * Navigate programmatically and sync the reactive graph. Navigating to the
     * URL the router already shows is a no-op (no duplicate history entry).
     * Fails closed (no-op) with no `window`.
     * @param to Target path/URL, e.g. `'/users/42?tab=bio'`.
     * @param options Navigation options.
     */
    (to: string, options?: NavigateOptions): void;
    /** Go back one entry in session history. No-op with no DOM. */
    back(): void;
    /** Go forward one entry in session history. No-op with no DOM. */
    forward(): void;
}

export const navigate: Navigate;

/**
 * Surgically write query parameters, preserving every key not named in `patch`.
 * A `null`/`undefined` value deletes its key; everything else is stringified.
 * The write-side mirror of `queryParam`; respects `{ replace }` and the
 * unchanged-URL no-op.
 *
 * @param patch keys to set (any value, stringified) or delete (`null`/`undefined`)
 * @param options navigation options
 */
export function setQuery(
    patch: Record<string, string | number | boolean | null | undefined>,
    options?: NavigateOptions
): void;

export interface ConfigureOptions {
    /**
     * `'history'` (default) or `'hash'`. In hash mode the whole route + query
     * surface lives after `#` (`#/users/42?sort=desc`); the public signal API is
     * identical, only the sync layer differs.
     */
    mode?: 'history' | 'hash';
    /**
     * A URL prefix (e.g. `'/app'`) stripped from the `pathname` signal on read
     * and prepended by `navigate` on write. For sub-path hosting. History mode
     * only (inert in hash mode, where the base lives before the `#`).
     */
    basePath?: string;
    /**
     * Seed the full URL in a no-DOM (SSR/test) environment. Throws in the
     * browser, where `window.location` is the source of truth. In hash mode the
     * fragment (after the first `#`) is taken as the app URL.
     */
    url?: string;
}

/**
 * Configure the router. Must be called before the first `navigate()` — the
 * router locks on first navigation and a later `configure()` throws.
 */
export function configure(options?: ConfigureOptions): void;

/**
 * Install a single synchronous navigation guard, or clear it with `null`. Runs
 * on the programmatic-navigation path only (`navigate`, `setQuery`,
 * `interceptLinks`) before the URL changes: return `false` to cancel, a string
 * to redirect (via `replace`), or anything else to proceed. Browser
 * Back/Forward is observed, never cancelled. A guard that throws aborts the
 * navigation and propagates, leaving the router usable.
 *
 * @param fn the guard, or `null` to clear
 * @returns teardown that clears this guard if it is still the current one
 */
export function beforeNavigate(
    fn: ((to: string) => boolean | string | void) | null
): () => void;

/**
 * Opt-in global link interceptor. Routes same-origin `<a>` clicks through
 * {@link navigate}; leaves modified clicks, external origins, `target="_blank"`,
 * `download`, and `mailto:`/`tel:` to the browser.
 *
 * @param root Element to delegate from. Defaults to `document.body`.
 * @returns Teardown that removes the listener (no-op in SSR/no-DOM).
 */
export function interceptLinks(root?: EventTarget): () => void;

// `_resetRouter` is a test-isolation utility exported from
// `@zakkster/lite-router/testing`, not this barrel.

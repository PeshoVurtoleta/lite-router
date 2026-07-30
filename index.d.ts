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
 * Compile a pattern into a matcher computed. The read returns a params object
 * when the current `pathname` matches, or `null` otherwise. Literal characters
 * are matched literally (regex-escaped); a single trailing slash is optional.
 *
 * @param pattern e.g. `'/users/:id'`, `'/files/:name.json'`, or `'*'` (catch-all)
 */
export function route(pattern: string): Computed<Record<string, string> | null>;

export interface NavigateOptions {
    /** Replace the current history entry instead of pushing a new one. */
    replace?: boolean;
}

export interface Navigate {
    /**
     * Navigate programmatically and sync the reactive graph.
     * @param to Target path/URL, e.g. `'/users/42?tab=bio'`.
     * @param options Navigation options.
     */
    (to: string, options?: NavigateOptions): void;
    /** Go back one entry in session history. */
    back(): void;
    /** Go forward one entry in session history. */
    forward(): void;
}

export const navigate: Navigate;

/**
 * Opt-in global link interceptor. Routes same-origin `<a>` clicks through
 * {@link navigate}; leaves modified clicks, external origins, `target="_blank"`,
 * `download`, and `mailto:`/`tel:` to the browser.
 *
 * @param root Element to delegate from. Defaults to `document.body`.
 * @returns Teardown that removes the listener (no-op in SSR/no-DOM).
 */
export function interceptLinks(root?: EventTarget): () => void;

/**
 * Reset the module to its initial state (clears caches, resets trunk signals,
 * re-binds listeners). Test-isolation utility only.
 * @internal
 */
export function _resetRouter(): void;

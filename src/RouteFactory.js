import { computed } from '@zakkster/lite-signal';
import { pathname } from './RouterCore.js';

// Reused to prevent downstream effects from firing continuously
// when navigating between different static routes.
const EMPTY_PARAMS = Object.freeze({});

/**
 * Setup-time compiler. Turns `'/users/:id/posts/:postId'` into an anchored
 * RegExp plus the ordered list of param names. Literal characters are
 * regex-escaped first so `.`/`+`/`(` etc. in a pattern match literally; the
 * trailing slash is made optional. Runs once per `route()` call, never on the
 * navigation hot path.
 *
 * @param {string} pattern
 * @returns {{ regex: RegExp, keys: string[] }}
 */
function compilePattern(pattern) {
    if (pattern === '*') return { regex: /.*/, keys: [] };

    const keys = [];

    // 1. Escape regex metacharacters safely BEFORE replacing params
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // 2. Extract :params and replace with capture groups
    let regexStr = escaped.replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
        keys.push(key);
        return '([^/]+)';
    });

    regexStr = regexStr.replace(/\/$/, '');
    return { regex: new RegExp(`^${regexStr}/?$`), keys };
}

/**
 * Create a matcher for `pattern` as a computed signal derived from `pathname`.
 * Reads as a function: returns a params object when the current path matches,
 * or `null` when it doesn't. Re-evaluates only when `pathname` changes, and —
 * because it's a computed with `Object.is` equality — only propagates to
 * subscribers when the *match result* actually changes.
 *
 * Static routes return a shared frozen `{}` (stable identity → no downstream
 * churn). Parametric routes build one params object per successful match.
 *
 * @param {string} pattern e.g. `'/users/:id'`, `'/files/:name.json'`, `'*'`
 * @returns {() => (Record<string, string> | null)} computed read
 *
 * @example
 *   const userRoute = route('/users/:id');
 *   effect(() => {
 *     const p = userRoute();
 *     if (p) render(p.id);          // fires only while on /users/:id
 *   });
 */
export function route(pattern) {
    const compiled = compilePattern(pattern);

    return computed(() => {
        const match = compiled.regex.exec(pathname());
        if (!match) return null;

        if (compiled.keys.length === 0) return EMPTY_PARAMS;

        const params = {};
        for (let i = 0; i < compiled.keys.length; i++) {
            try {
                params[compiled.keys[i]] = decodeURIComponent(match[i + 1]);
            } catch {
                // Fallback to raw match if decodeURIComponent throws a URIError
                params[compiled.keys[i]] = match[i + 1];
            }
        }

        return params;
    });
}
/**
 * Shared torture kit: a seedable PRNG, the naive reference matcher used as an
 * oracle against route(), and the generators that feed both. Imported by the
 * history-mode suite (torture.test.js) and the hash-mode suite
 * (torture-hash.test.js) so the two prove parity against the *same* fuzz and the
 * *same* oracle - the only difference between them is the sync layer under test.
 */

// ---------------------------------------------------------
//  Deterministic PRNG + helpers
// ---------------------------------------------------------

/** mulberry32 - tiny seedable PRNG so a failure is reproducible from its seed. */
export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const pick = (rng, arr) => arr[(rng() * arr.length) | 0];
export const intBetween = (rng, lo, hi) => lo + ((rng() * (hi - lo + 1)) | 0);

/** route()'s own decode contract: decoded, or the raw segment if it throws. */
export function tryDecode(seg) {
    try {
        return decodeURIComponent(seg);
    } catch {
        return seg;
    }
}

export function splitSegs(p) {
    const parts = p.split('/');
    if (parts[0] === '') parts.shift();
    return parts;
}
export const stripOneTrailingSlash = (p) => p.replace(/\/$/, '');

/**
 * Naive reference matcher, deliberately written a different way than
 * compilePattern (string split, no regex). Mirrors the documented contract:
 * one segment per pattern segment, `:name` captures a non-empty segment and is
 * URL-decoded, a literal must match exactly, one trailing slash is optional.
 */
export function refMatch(pattern, path) {
    if (pattern === '*') return {};
    const pSegs = splitSegs(stripOneTrailingSlash(pattern));
    const aSegs = splitSegs(stripOneTrailingSlash(path));
    if (pSegs.length !== aSegs.length) return null;
    const params = {};
    for (let i = 0; i < pSegs.length; i++) {
        const ps = pSegs[i];
        if (ps.charCodeAt(0) === 58 /* ':' */) {
            if (aSegs[i].length === 0) return null; // [^/]+ requires >= 1 char
            params[ps.slice(1)] = tryDecode(aSegs[i]);
        } else if (ps !== aSegs[i]) {
            return null;
        }
    }
    return params;
}

// Chars that survive `new URL()` pathname normalisation unchanged. Includes
// regex metacharacters (. + ( )) so the fuzz exercises compilePattern's
// escaping. Excludes '/' ':' '*' ' ' to stay unambiguous and non-normalised.
export const LITERAL_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789.+()-_';
export const NAME_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';
// Raw param values (pre-encode); may include chars that URL-encode, since the
// value is put through encodeURIComponent and route() decodes it back.
// Includes chars that URL-encode (space, /, ?, #, non-ASCII) so the encode/
// decode round-trip is exercised; \u escapes keep this source file ASCII-only.
export const VALUE_CHARS = 'abcXYZ012 /?#&=.+()%\u00e9\u00b5';

export function randLiteral(rng) {
    let s = '';
    const n = intBetween(rng, 1, 8);
    for (let i = 0; i < n; i++) s += pick(rng, LITERAL_CHARS);
    return s;
}
export function randName(rng, used) {
    for (;;) {
        let s = '';
        const n = intBetween(rng, 1, 6);
        for (let i = 0; i < n; i++) s += pick(rng, NAME_CHARS);
        if (!used.has(s)) {
            used.add(s);
            return s;
        }
    }
}
export function randValue(rng) {
    let s = '';
    const n = intBetween(rng, 1, 6);
    for (let i = 0; i < n; i++) s += pick(rng, VALUE_CHARS);
    return s;
}

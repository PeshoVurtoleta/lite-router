/**
 * Torture / edge-case suite for the shipped v1.0.x surface.
 *
 * Six pressures, all deterministic (seeded PRNG, seed printed on failure):
 *   1. Pattern/matcher fuzz  - route() vs a naive segment-split reference matcher.
 *   2. Percent-encoding fuzz - decodeURIComponent fallback never throws.
 *   3. Event-storm ordering  - interleaved navigate/popstate/hashchange converge.
 *   4. queryParam cache      - N distinct keys grow linearly and fail CLOSED at
 *                              the registry ceiling (documents LR-02).
 *   5. Edge-case pinning matrix - the surprising-but-correct behaviours, locked.
 *   6. SSR fail-closed       - writing the URL with no window must not crash.
 *
 * Nothing here needs an unbuilt feature; it hardens what is already published.
 *
 * Node caps its default reactive registry at 1024 live nodes and fails closed
 * (CapacityError) past it. `route()`/`queryParam()` each mint one computed, so
 * the fuzz disposes every throwaway route it creates - keeping the graph flat
 * and running against the real production registry rather than an inflated one.
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const { pathname, hash, query, queryParam, navigate, _resetRouter } =
    await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect, stats, dispose } = await import('@zakkster/lite-signal');

beforeEach(() => _resetRouter());

// ─────────────────────────────────────────────────────────
//  Deterministic PRNG + helpers
// ─────────────────────────────────────────────────────────

/** mulberry32 - tiny seedable PRNG so a failure is reproducible from its seed. */
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const pick = (rng, arr) => arr[(rng() * arr.length) | 0];
const intBetween = (rng, lo, hi) => lo + ((rng() * (hi - lo + 1)) | 0);

/** route()'s own decode contract: decoded, or the raw segment if it throws. */
function tryDecode(seg) {
    try {
        return decodeURIComponent(seg);
    } catch {
        return seg;
    }
}

function splitSegs(p) {
    const parts = p.split('/');
    if (parts[0] === '') parts.shift();
    return parts;
}
const stripOneTrailingSlash = (p) => p.replace(/\/$/, '');

/**
 * Naive reference matcher, deliberately written a different way than
 * compilePattern (string split, no regex). Mirrors the documented contract:
 * one segment per pattern segment, `:name` captures a non-empty segment and is
 * URL-decoded, a literal must match exactly, one trailing slash is optional.
 */
function refMatch(pattern, path) {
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
const LITERAL_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789.+()-_';
const NAME_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';
// Raw param values (pre-encode); may include chars that URL-encode, since the
// value is put through encodeURIComponent and route() decodes it back.
// Includes chars that URL-encode (space, /, ?, #, non-ASCII) so the encode/
// decode round-trip is exercised; \u escapes keep this source file ASCII-only.
const VALUE_CHARS = 'abcXYZ012 /?#&=.+()%\u00e9\u00b5';

function randLiteral(rng) {
    let s = '';
    const n = intBetween(rng, 1, 8);
    for (let i = 0; i < n; i++) s += pick(rng, LITERAL_CHARS);
    return s;
}
function randName(rng, used) {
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
function randValue(rng) {
    let s = '';
    const n = intBetween(rng, 1, 6);
    for (let i = 0; i < n; i++) s += pick(rng, VALUE_CHARS);
    return s;
}

// ─────────────────────────────────────────────────────────
//  1. Pattern / matcher fuzz
// ─────────────────────────────────────────────────────────

test('FUZZ: route() agrees with a naive reference matcher (matching paths)', () => {
    const SEED = 0x1234abcd;
    const rng = mulberry32(SEED);
    const N = 3000;

    for (let iter = 0; iter < N; iter++) {
        const segCount = intBetween(rng, 1, 5);
        const used = new Set();
        const patSegs = [];
        const rawValues = {}; // name -> raw value we expect back, decoded

        for (let i = 0; i < segCount; i++) {
            if (rng() < 0.5) {
                patSegs.push(randLiteral(rng));
            } else {
                const name = randName(rng, used);
                patSegs.push(':' + name);
                rawValues[name] = randValue(rng);
            }
        }

        const pattern = '/' + patSegs.join('/');
        const pathSegs = patSegs.map((ps) =>
            ps.charCodeAt(0) === 58 ? encodeURIComponent(rawValues[ps.slice(1)]) : ps
        );
        let path = '/' + pathSegs.join('/');
        if (rng() < 0.3) path += '/'; // exercise the optional trailing slash

        const r = route(pattern);
        navigate(path);

        // Oracle runs on what the router actually sees (post URL normalisation),
        // which by construction equals `path` for this charset.
        const seen = pathname();
        const expected = refMatch(pattern, seen);
        const actual = r();

        const ctx = `seed=${SEED.toString(16)} iter=${iter} pattern=${JSON.stringify(
            pattern
        )} path=${JSON.stringify(seen)}`;
        assert.deepEqual(actual, expected, `match disagreement: ${ctx}`);

        // And every param round-trips its raw value through encode/decode.
        if (expected) {
            for (const name of Object.keys(rawValues)) {
                assert.equal(actual[name], rawValues[name], `value round-trip: ${ctx} key=${name}`);
            }
        }
        dispose(r); // keep the graph flat - this is a throwaway matcher
    }
});

test('FUZZ: route() agrees on non-matching paths (segment count / literal corruption)', () => {
    const SEED = 0x0badf00d;
    const rng = mulberry32(SEED);
    const N = 2000;
    let negatives = 0;

    for (let iter = 0; iter < N; iter++) {
        const segCount = intBetween(rng, 1, 4);
        const used = new Set();
        const patSegs = [];
        const rawValues = {};
        for (let i = 0; i < segCount; i++) {
            if (rng() < 0.5) patSegs.push(randLiteral(rng));
            else {
                const name = randName(rng, used);
                patSegs.push(':' + name);
                rawValues[name] = randValue(rng);
            }
        }
        const pattern = '/' + patSegs.join('/');
        const pathSegs = patSegs.map((ps) =>
            ps.charCodeAt(0) === 58 ? encodeURIComponent(rawValues[ps.slice(1)]) : ps
        );

        // Perturb into a guaranteed non-match: drop, add, or corrupt a segment.
        const mode = intBetween(rng, 0, 2);
        if (mode === 0) {
            pathSegs.push(randLiteral(rng)); // extra segment
        } else if (mode === 1 && pathSegs.length > 1) {
            pathSegs.pop(); // missing segment
        } else {
            // Corrupt a literal segment so it cannot match (skip if all-param).
            const litIdx = patSegs.findIndex((s) => s.charCodeAt(0) !== 58);
            if (litIdx === -1) continue;
            pathSegs[litIdx] = pathSegs[litIdx] + 'ZZZ_no_match';
        }

        const path = '/' + pathSegs.join('/');
        const r = route(pattern);
        navigate(path);
        const seen = pathname();
        const expected = refMatch(pattern, seen);
        const ctx = `seed=${SEED.toString(16)} iter=${iter} pattern=${JSON.stringify(
            pattern
        )} path=${JSON.stringify(seen)}`;
        assert.deepEqual(r(), expected, `negative disagreement: ${ctx}`);
        if (expected === null) negatives++;
        dispose(r);
    }
    assert.ok(negatives > N / 2, 'the negative fuzz actually produced mostly non-matches');
});

test('FUZZ: compilePattern never throws on regex-metacharacter-laden patterns', () => {
    const SEED = 0xfeedface;
    const rng = mulberry32(SEED);
    const META = '.*+?^${}()|[]\\'.split('');
    for (let iter = 0; iter < 2000; iter++) {
        let pat = '/';
        const n = intBetween(rng, 1, 12);
        for (let i = 0; i < n; i++) pat += pick(rng, [...META, 'a', '1', '/', ':id', '-']);
        let r;
        assert.doesNotThrow(() => {
            r = route(pat);
            navigate('/anything/here');
            r(); // force evaluation of the compiled regex against a path
        }, `pattern crashed: seed=${SEED.toString(16)} iter=${iter} pattern=${JSON.stringify(pat)}`);
        if (r) dispose(r);
    }
});

// ─────────────────────────────────────────────────────────
//  2. Percent-encoding fuzz
// ─────────────────────────────────────────────────────────

test('FUZZ: malformed percent-encoding never throws; router falls back to raw', () => {
    const SEED = 0xdeadbeef;
    const rng = mulberry32(SEED);
    const HEX = '0123456789abcdefABCDEF';
    const NASTY = ['%', '%A', '%GG', '%zz', '%E0%A4%A', '%C0%80', 'a%', '%%', '100%'];
    const r = route('/x/:v'); // one matcher, reused across the whole storm

    for (let iter = 0; iter < 3000; iter++) {
        // Build a nasty single-segment value: a mix of stray %, bad hex, good hex.
        let seg = '';
        const n = intBetween(rng, 1, 8);
        for (let i = 0; i < n; i++) {
            const roll = rng();
            if (roll < 0.4) seg += pick(rng, NASTY);
            else if (roll < 0.7) seg += '%' + pick(rng, HEX) + pick(rng, HEX);
            else seg += pick(rng, 'abcXYZ012.-_');
        }

        const ctx = `seed=${SEED.toString(16)} iter=${iter} seg=${JSON.stringify(seg)}`;
        let params;
        assert.doesNotThrow(() => {
            navigate('/x/' + seg);
            params = r();
        }, `router threw on nasty segment: ${ctx}`);

        // Oracle against what the router actually sees: URL path normalisation
        // may legitimately collapse a `.`/`..` segment (so `/x/.` -> `/x/` and
        // the param no longer matches). The router must agree with the naive
        // reference matcher run over that same normalised path - and when it
        // does match, the value is decode-or-raw of the segment.
        const seen = pathname();
        assert.deepEqual(r(), refMatch('/x/:v', seen), `fallback contract broken: ${ctx}`);
        if (params) assert.equal(params.v, tryDecode(seen.slice('/x/'.length)), ctx);
    }
    dispose(r);
});

// ─────────────────────────────────────────────────────────
//  3. Event-storm ordering
// ─────────────────────────────────────────────────────────

test('STORM: interleaved navigate/popstate/hashchange converge to location truth', () => {
    const SEED = 0xc0ffee42;
    const rng = mulberry32(SEED);

    // A pathname-only reader must not wake on hash-only changes, even in a storm.
    let pathRuns = 0;
    const stopPath = effect(() => {
        pathname();
        pathRuns++;
    });
    assert.equal(pathRuns, 1);

    const PATHS = ['/a', '/a/b', '/x?q=1', '/x?q=2&r=3', '/users/7?sort=asc', '/'];
    const HASHES = ['#top', '#bio', '#', '#s-2'];
    let lastPathname = pathname();
    let pathChanges = 0;

    for (let i = 0; i < 500; i++) {
        const op = intBetween(rng, 0, 2);
        if (op === 0) {
            navigate(pick(rng, PATHS));
        } else if (op === 1) {
            window.__navigatePopstate(pick(rng, PATHS));
        } else {
            window.__setHash(pick(rng, HASHES));
        }

        // Invariant: after every op the trunk signals equal the browser truth.
        assert.equal(pathname(), window.location.pathname, `pathname torn at op ${i}`);
        assert.equal(hash(), window.location.hash, `hash torn at op ${i}`);
        assert.equal(
            query().get('q') ?? null,
            new URLSearchParams(window.location.search).get('q'),
            `query torn at op ${i}`
        );

        if (pathname() !== lastPathname) {
            pathChanges++;
            lastPathname = pathname();
        }
    }

    // The pathname effect fired exactly once per real pathname change, plus the
    // creation run - never for a hash-only op. Bounded, not runaway.
    assert.equal(pathRuns, pathChanges + 1, 'pathname effect woke only on real pathname changes');
    stopPath();
});

// ─────────────────────────────────────────────────────────
//  4. Edge-case pinning matrix (surprising-but-correct, locked)
// ─────────────────────────────────────────────────────────

test('EDGE: `*` is catch-all ONLY as the whole pattern; a segment `*` is literal', () => {
    const catchAll = route('*');
    navigate('/literally/anything?x=1');
    assert.deepEqual(catchAll(), {}, 'bare * matches everything');

    const starSeg = route('/files/*');
    navigate('/files/report');
    assert.equal(starSeg(), null, 'the * in /files/* is a LITERAL star, not a wildcard');
    navigate('/files/*');
    assert.deepEqual(starSeg(), {}, 'it matches a literal star segment');
    dispose(catchAll);
    dispose(starSeg);
});

test('EDGE: adjacent params in one segment are greedy on the first (documented)', () => {
    const r = route('/:a-:b');
    navigate('/foo-bar-baz');
    assert.deepEqual(
        r(),
        { a: 'foo-bar', b: 'baz' },
        'first param [^/]+ is greedy up to the last literal separator'
    );
    dispose(r);
});

test('EDGE: a literal suffix around a param is greedy up to that suffix', () => {
    const r = route('/f/:n.json');
    navigate('/f/a.b.json');
    assert.deepEqual(r(), { n: 'a.b' }, ':n captures up to the final .json');
    navigate('/f/a.b.txt');
    assert.equal(r(), null, 'the literal .json suffix is required');
    dispose(r);
});

test('EDGE: an empty segment (double slash) does not satisfy a param', () => {
    const r = route('/a/:id');
    navigate('/a//');
    assert.equal(r(), null, ':id is [^/]+ and cannot be empty');
    dispose(r);
});

test('EDGE: regex metacharacters inside a param VALUE are captured verbatim', () => {
    const r = route('/x/:v');
    navigate('/x/' + encodeURIComponent('a(b)c.+*'));
    assert.deepEqual(r(), { v: 'a(b)c.+*' }, 'the value is data, never interpreted as regex');
    dispose(r);
});

// ─────────────────────────────────────────────────────────
//  5. queryParam cache growth (LR-02, documented invariant)
// ─────────────────────────────────────────────────────────

test('INVARIANT: reusing a key is free (repeated keys -> constant nodes)', () => {
    const before = stats().activeNodes;
    for (let i = 0; i < 20000; i++) {
        queryParam('sort');
        queryParam('page');
    }
    const after = stats().activeNodes;
    assert.equal(after - before, 2, 'exactly two cached computeds regardless of call count');
});

test('INVARIANT: distinct keys grow the graph one node each (LR-02, linear)', () => {
    const K = 500;
    const handles = [];
    const before = stats().activeNodes;
    for (let i = 0; i < K; i++) handles.push(queryParam('grow_' + i));
    const after = stats().activeNodes;
    assert.equal(after - before, K, 'one computed per DISTINCT key - keys must be enumerable');
    for (const h of handles) dispose(h); // restore headroom for the ceiling test
});

test('INVARIANT: unbounded distinct keys FAIL CLOSED at the registry ceiling (LR-02)', () => {
    // The router uses the process default registry, hard-capped at 1024 live
    // nodes. Minting a queryParam per dynamic key does not leak silently: it
    // fails closed with a CapacityError once the ceiling is reached. That is the
    // executable consequence of "keys must be statically enumerable".
    const handles = [];
    let threw = null;
    try {
        for (let i = 0; i < 5000; i++) handles.push(queryParam('dynamic_' + i));
    } catch (e) {
        threw = e;
    }
    for (const h of handles) dispose(h); // clean up before the assertion can fail

    assert.ok(threw, 'thousands of distinct keys eventually hit the ceiling');
    assert.equal(threw.constructor.name, 'CapacityError', 'it fails closed, not silently');
});

// ─────────────────────────────────────────────────────────
//  6. SSR fail-closed: writing the URL with no window must not throw
// ─────────────────────────────────────────────────────────

test('SSR: navigate()/back()/forward() are inert (not a crash) with no window', () => {
    const savedWindow = globalThis.window;
    const savedHistory = globalThis.history;
    try {
        delete globalThis.window;
        delete globalThis.history;
        assert.doesNotThrow(() => navigate('/x'), 'navigate must fail closed, not ReferenceError');
        assert.doesNotThrow(() => navigate('/x', { replace: true }), 'replace path too');
        assert.doesNotThrow(() => navigate.back(), 'back() must be inert with no window');
        assert.doesNotThrow(() => navigate.forward(), 'forward() must be inert with no window');
    } finally {
        globalThis.window = savedWindow;
        globalThis.history = savedHistory;
    }
});

/**
 * The hash-mode half of the torture battery. The history-mode pressures live in
 * torture.test.js; this file re-runs the mode-sensitive ones - pattern fuzz,
 * percent-encoding fuzz, and the event storm - against the hash sync layer,
 * fuzzing from the SAME seeds through the SAME oracle (torture-kit.js). The only
 * variable between the two files is where the route lives: in the path, or after
 * the '#'. Anything that disagrees is a hash-mode-specific bug.
 *
 * The event storm is the point of the file: hash mode is driven by hashchange,
 * back/forward can fire either popstate or hashchange, and the route, query, and
 * an inner fragment all share one '#'. That three-way split under a storm has
 * never been fuzzed before LR3.
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';
import {
    mulberry32, pick, intBetween, tryDecode, refMatch,
    randLiteral, randName, randValue,
} from './helpers/torture-kit.js';

installDOM('https://app.test/');

const { pathname, hash, query, navigate, configure, _resetRouter } =
    await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect, dispose } = await import('@zakkster/lite-signal');

// Every test runs in hash mode. _resetRouter() returns to history mode, so
// re-arm hash mode after each reset.
beforeEach(() => {
    _resetRouter();
    configure({ mode: 'hash' });
});

/**
 * Independent hash-fragment truth extractor, written by hand (indexOf/slice, no
 * `new URL`) so it does not merely re-run the router's parseHashFragment. Mirrors
 * the documented contract: strip one leading '#', force a leading '/', then split
 * off the FIRST inner '#' as the fragment and the FIRST '?' as the query.
 */
function hashTruth() {
    let frag = window.location.hash;
    if (frag.charCodeAt(0) === 35 /* '#' */) frag = frag.slice(1);
    if (frag === '') frag = '/';
    else if (frag.charCodeAt(0) !== 47 /* '/' */) frag = '/' + frag;
    let inner = '';
    const hi = frag.indexOf('#');
    if (hi >= 0) { inner = frag.slice(hi); frag = frag.slice(0, hi); }
    let search = '';
    const qi = frag.indexOf('?');
    if (qi >= 0) { search = frag.slice(qi); frag = frag.slice(0, qi); }
    return { pathname: frag, search, hash: inner };
}

// ---------------------------------------------------------
//  1. Pattern / matcher fuzz (through the fragment)
// ---------------------------------------------------------

test('HASH FUZZ: route() agrees with the reference matcher (matching paths)', () => {
    const SEED = 0x1234abcd; // same seed as the history suite: identical inputs
    const rng = mulberry32(SEED);
    const N = 3000;

    for (let iter = 0; iter < N; iter++) {
        const segCount = intBetween(rng, 1, 5);
        const used = new Set();
        const patSegs = [];
        const rawValues = {};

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
        if (rng() < 0.3) path += '/';

        const r = route(pattern);
        navigate(path); // in hash mode this writes location.hash = '#' + path

        const seen = pathname();
        const expected = refMatch(pattern, seen);
        const actual = r();

        const ctx = `seed=${SEED.toString(16)} iter=${iter} pattern=${JSON.stringify(
            pattern
        )} path=${JSON.stringify(seen)} hash=${JSON.stringify(window.location.hash)}`;
        assert.deepEqual(actual, expected, `hash-mode match disagreement: ${ctx}`);

        if (expected) {
            for (const name of Object.keys(rawValues)) {
                assert.equal(actual[name], rawValues[name], `value round-trip: ${ctx} key=${name}`);
            }
        }
        dispose(r);
    }
});

test('HASH FUZZ: route() agrees on non-matching paths', () => {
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

        const perturb = intBetween(rng, 0, 2);
        if (perturb === 0) {
            pathSegs.push(randLiteral(rng));
        } else if (perturb === 1 && pathSegs.length > 1) {
            pathSegs.pop();
        } else {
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
        assert.deepEqual(r(), expected, `hash-mode negative disagreement: ${ctx}`);
        if (expected === null) negatives++;
        dispose(r);
    }
    assert.ok(negatives > N / 2, 'the negative fuzz produced mostly non-matches');
});

// ---------------------------------------------------------
//  2. Percent-encoding fuzz (through the fragment)
// ---------------------------------------------------------

test('HASH FUZZ: malformed percent-encoding never throws; falls back to raw', () => {
    const SEED = 0xdeadbeef;
    const rng = mulberry32(SEED);
    const HEX = '0123456789abcdefABCDEF';
    const NASTY = ['%', '%A', '%GG', '%zz', '%E0%A4%A', '%C0%80', 'a%', '%%', '100%'];
    const r = route('/x/:v');

    for (let iter = 0; iter < 3000; iter++) {
        let seg = '';
        const n = intBetween(rng, 1, 8);
        for (let i = 0; i < n; i++) {
            const roll = rng();
            if (roll < 0.4) seg += pick(rng, NASTY);
            else if (roll < 0.7) seg += '%' + pick(rng, HEX) + pick(rng, HEX);
            else seg += pick(rng, 'abcXYZ012.-_');
        }

        const ctx = `seed=${SEED.toString(16)} iter=${iter} seg=${JSON.stringify(seg)} hash=${JSON.stringify(window.location.hash)}`;
        assert.doesNotThrow(() => {
            navigate('/x/' + seg);
            r();
        }, `hash-mode router threw on nasty segment: ${ctx}`);

        const seen = pathname();
        assert.deepEqual(r(), refMatch('/x/:v', seen), `fallback contract broken: ${ctx}`);
        const params = r();
        if (params) assert.equal(params.v, tryDecode(seen.slice('/x/'.length)), ctx);
    }
    dispose(r);
});

// ---------------------------------------------------------
//  3. Event storm: navigate / popstate / hashchange in hash mode
// ---------------------------------------------------------

test('HASH STORM: navigate/popstate/hashchange converge to fragment truth', () => {
    const SEED = 0xc0ffee42;
    const rng = mulberry32(SEED);

    // A pathname reader must stay asleep through inner-fragment-only churn, even
    // under a storm where the route, query, and inner '#' share one fragment.
    let pathRuns = 0;
    const stopPath = effect(() => {
        pathname();
        pathRuns++;
    });
    assert.equal(pathRuns, 1);

    // Routes carrying query and an inner fragment, so the three-way split of the
    // single '#' is exercised on every op.
    const ROUTES = [
        '/a', '/a/b', '/x?q=1', '/x?q=2&r=3', '/users/7?sort=asc#bio',
        '/x?q=1#one', '/x?q=1#two', '/', '/deep/path?q=9#end',
    ];
    let lastPathname = pathname();
    let pathChanges = 0;

    for (let i = 0; i < 500; i++) {
        const op = intBetween(rng, 0, 2);
        const route_ = pick(rng, ROUTES);
        if (op === 0) {
            navigate(route_);
        } else if (op === 1) {
            // Back/forward: the fragment changes, popstate fires.
            window.__navigatePopstate('#' + route_);
        } else {
            // External #edit: hashchange fires. In hash mode this seeds the route.
            window.__setHash(route_);
        }

        const truth = hashTruth();
        assert.equal(pathname(), truth.pathname, `pathname torn at op ${i} hash=${window.location.hash}`);
        assert.equal(hash(), truth.hash, `inner fragment torn at op ${i} hash=${window.location.hash}`);
        assert.equal(
            query().get('q') ?? null,
            new URLSearchParams(truth.search).get('q'),
            `query torn at op ${i} hash=${window.location.hash}`
        );

        if (pathname() !== lastPathname) {
            pathChanges++;
            lastPathname = pathname();
        }
    }

    // The pathname effect woke exactly once per real pathname change (plus its
    // creation run) - never for a query- or inner-fragment-only op in the storm.
    assert.equal(pathRuns, pathChanges + 1, 'pathname effect woke only on real pathname changes');
    stopPath();
});

// ---------------------------------------------------------
//  4. Hash-mode-specific edges (no history-mode analogue)
// ---------------------------------------------------------

test('HASH EDGE: an empty/bare fragment reads as the root route', () => {
    navigate('/somewhere?x=1#f');
    window.__setHash('#'); // user cleared the fragment to a bare '#'
    assert.equal(pathname(), '/', 'bare # is the root');
    assert.equal(query().get('x'), null, 'query cleared with the fragment');
    assert.equal(hash(), '', 'no inner fragment');
});

test('HASH EDGE: a fragment without a leading slash still yields a rooted path', () => {
    window.__setHash('users/9'); // note: no leading slash after the '#'
    assert.equal(pathname(), '/users/9', 'leading slash is synthesised');
});

test('HASH EDGE: query and inner fragment survive a popstate round-trip', () => {
    navigate('/board?tab=chat#msg-5');
    window.__navigatePopstate('#/home'); // back
    assert.equal(pathname(), '/home');
    window.__navigatePopstate('#/board?tab=chat#msg-5'); // forward
    assert.equal(pathname(), '/board');
    assert.equal(query().get('tab'), 'chat');
    assert.equal(hash(), '#msg-5');
});

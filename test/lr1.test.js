/**
 * LR1 (v1.1.0) write-side ergonomics + config:
 *   setQuery, queryObject, configure({ url, basePath }), basePath round-trip,
 *   the unchanged-URL no-op (LR-04), and the URLSearchParams trap (LR-01) made
 *   executable.
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const {
    pathname,
    hash,
    query,
    queryParam,
    queryObject,
    navigate,
    setQuery,
    configure,
    _resetRouter,
} = await import('../src/RouterCore.js');
const { effect } = await import('@zakkster/lite-signal');

beforeEach(() => _resetRouter());

// ─────────────────────────────────────────────────────────
//  setQuery — surgical query writes
// ─────────────────────────────────────────────────────────

test('setQuery preserves untouched keys and updates the named one', () => {
    navigate('/list?sort=asc&page=1');
    setQuery({ page: 2 });
    assert.equal(query().get('sort'), 'asc', 'sort was preserved');
    assert.equal(query().get('page'), '2', 'page updated and stringified');
    assert.equal(pathname(), '/list', 'pathname untouched');
});

test('setQuery deletes a key on null / undefined', () => {
    navigate('/x?a=1&b=2&c=3');
    setQuery({ a: null, b: undefined });
    assert.equal(query().get('a'), null);
    assert.equal(query().get('b'), null);
    assert.equal(query().get('c'), '3', 'untouched key survives');
});

test('setQuery stringifies numbers and booleans per the documented rule', () => {
    navigate('/x');
    setQuery({ n: 42, ok: true, off: false });
    assert.equal(query().get('n'), '42');
    assert.equal(query().get('ok'), 'true');
    assert.equal(query().get('off'), 'false');
});

test('setQuery is surgical: changing ?page does not wake a ?sort consumer', () => {
    navigate('/list?sort=asc&page=1');
    const sort = queryParam('sort');
    let runs = 0;
    const stop = effect(() => {
        sort();
        runs++;
    });
    assert.equal(runs, 1);
    setQuery({ page: 2 });
    assert.equal(runs, 1, 'sort consumer stayed asleep');
    setQuery({ sort: 'desc' });
    assert.equal(runs, 2, 'sort consumer woke exactly once, only when sort changed');
    stop();
});

test('setQuery preserves the hash', () => {
    navigate('/p?a=1#section');
    setQuery({ a: 2 });
    assert.equal(hash(), '#section');
    assert.equal(query().get('a'), '2');
});

test('setQuery({}, ...) on an unchanged query is a no-op for effects', () => {
    navigate('/x?a=1');
    let runs = 0;
    const stop = effect(() => {
        pathname();
        runs++;
    });
    assert.equal(runs, 1);
    setQuery({ a: 1 }); // same value -> identical URL -> no-op
    assert.equal(runs, 1, 'no navigation happened for an unchanged query');
    stop();
});

// ─────────────────────────────────────────────────────────
//  LR-04 — the unchanged-URL no-op
// ─────────────────────────────────────────────────────────

test('LR-04: two identical navigate() calls do not both push (unchanged = no-op)', () => {
    navigate('/same?a=1#h');
    let runs = 0;
    const stop = effect(() => {
        pathname();
        runs++;
    });
    navigate('/same?a=1#h'); // byte-identical to the current URL
    assert.equal(runs, 1, 'identical navigation is a no-op');
    navigate('/same?a=2#h'); // one thing moved
    assert.equal(pathname(), '/same');
    assert.equal(query().get('a'), '2', 'a real change still lands');
    stop();
});

// ─────────────────────────────────────────────────────────
//  queryObject — the URLSearchParams escape hatch (LR-01)
// ─────────────────────────────────────────────────────────

test('queryObject returns a plain-object snapshot', () => {
    navigate('/x?sort=asc&page=2');
    assert.deepEqual(queryObject(), { sort: 'asc', page: '2' });
});

test('queryObject allocates a fresh object each call (safe to mutate)', () => {
    navigate('/x?a=1');
    const a = queryObject();
    const b = queryObject();
    assert.notEqual(a, b, 'distinct objects');
    a.a = 'mutated';
    assert.equal(queryObject().a, '1', 'mutating the snapshot never touches the URL');
});

test('LR-01: the URLSearchParams trap — spread/JSON are empty, queryObject is not', () => {
    navigate('/x?sort=asc');
    const raw = query();
    // The trap, executable: URLSearchParams does not enumerate as own-props.
    assert.deepEqual({ ...raw }, {}, 'spread of a URLSearchParams is empty');
    assert.equal(JSON.stringify(raw), '{}', 'JSON.stringify of a URLSearchParams is {}');
    assert.equal(raw.get('sort'), 'asc', 'the right way: .get()');
    // queryObject is the escape hatch.
    assert.deepEqual(queryObject(), { sort: 'asc' }, 'queryObject snapshots correctly');
});

// ─────────────────────────────────────────────────────────
//  basePath — sub-path hosting round-trip
// ─────────────────────────────────────────────────────────

test('basePath: navigate under /app produces /app/x in the URL and /x in the signal', () => {
    configure({ basePath: '/app' });
    navigate('/users/42');
    assert.equal(window.location.pathname, '/app/users/42', 'base prepended in the real URL');
    assert.equal(pathname(), '/users/42', 'base stripped from the signal');
});

test('basePath: the base root maps to "/"', () => {
    configure({ basePath: '/app' });
    navigate('/');
    assert.equal(window.location.pathname, '/app/', 'base prepended');
    assert.equal(pathname(), '/', 'stripped back to root');
});

test('basePath normalises trailing slash and missing leading slash', () => {
    configure({ basePath: 'app/' }); // no leading slash, trailing slash
    navigate('/x');
    assert.equal(window.location.pathname, '/app/x');
    assert.equal(pathname(), '/x');
});

test('basePath: a path outside the base is left untouched on read', () => {
    configure({ basePath: '/app' });
    // Simulate the browser sitting outside the base (e.g. a hard link elsewhere).
    window.__navigatePopstate('/other/page');
    assert.equal(pathname(), '/other/page', 'not under base -> passed through');
});

// ─────────────────────────────────────────────────────────
//  configure — lock contract
// ─────────────────────────────────────────────────────────

test('configure() throws after the first navigation (locks)', () => {
    navigate('/x'); // locks
    assert.throws(() => configure({ basePath: '/late' }), /before the first navigation/);
});

test('configure({ url }) throws in the browser (window drives the URL)', () => {
    assert.throws(() => configure({ url: '/seed' }), /no-DOM\/SSR seam/);
});

test('configure(undefined) is a harmless no-op', () => {
    assert.doesNotThrow(() => configure());
    assert.doesNotThrow(() => configure(null));
});

// ─────────────────────────────────────────────────────────
//  configure({ url }) — SSR seed with no window
// ─────────────────────────────────────────────────────────

test('configure({ url }) seeds a full URL with no window, and navigate drives a virtual location', () => {
    const savedWindow = globalThis.window;
    const savedHistory = globalThis.history;
    try {
        delete globalThis.window;
        delete globalThis.history;
        _resetRouter(); // clean slate with no window

        configure({ url: '/start?tab=bio#top' });
        assert.equal(pathname(), '/start', 'pathname seeded from the configured URL');
        assert.equal(query().get('tab'), 'bio', 'query seeded');
        assert.equal(hash(), '#top', 'hash seeded');

        navigate('/next?x=1');
        assert.equal(pathname(), '/next', 'virtual navigation moved the pathname');
        assert.equal(query().get('x'), '1');
        assert.equal(hash(), '', 'hash cleared by the new URL');
    } finally {
        globalThis.window = savedWindow;
        globalThis.history = savedHistory;
        _resetRouter();
    }
});

test('configure({ url, basePath }) strips the base under SSR too', () => {
    const savedWindow = globalThis.window;
    const savedHistory = globalThis.history;
    try {
        delete globalThis.window;
        delete globalThis.history;
        _resetRouter();

        configure({ url: '/app/dashboard', basePath: '/app' });
        assert.equal(pathname(), '/dashboard', 'base stripped from the seeded URL');
    } finally {
        globalThis.window = savedWindow;
        globalThis.history = savedHistory;
        _resetRouter();
    }
});

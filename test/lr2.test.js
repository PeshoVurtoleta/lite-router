// LR2 (v1.2.0): hash-mode semantics, the beforeNavigate guard, and
// queryParamAll. The cross-mode API parity lives in dualmode.test.js; this file
// pins the behaviours new in 1.2.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const {
    pathname, hash, query, queryParam, queryParamAll,
    navigate, setQuery, configure, beforeNavigate, _resetRouter,
} = await import('../src/RouterCore.js');
const { effect } = await import('@zakkster/lite-signal');

beforeEach(() => _resetRouter());

// --- hash mode: the fragment-within-fragment --------------------------------

test('hash mode: the whole route+query lives after # in the real URL', () => {
    configure({ mode: 'hash' });
    navigate('/users/42?sort=desc');
    assert.equal(window.location.hash, '#/users/42?sort=desc');
    assert.equal(pathname(), '/users/42');
    assert.equal(query().get('sort'), 'desc');
});

test('hash mode: an inner # is the hash trunk (#/a?b=c#section -> #section)', () => {
    configure({ mode: 'hash' });
    navigate('/a?b=c#section');
    assert.equal(pathname(), '/a');
    assert.equal(query().get('b'), 'c');
    assert.equal(hash(), '#section', 'the inner fragment becomes the hash signal');
    assert.equal(window.location.hash, '#/a?b=c#section');
});

test('hash mode: an inner-fragment-only change wakes hash, not pathname', () => {
    configure({ mode: 'hash' });
    navigate('/page?x=1#one');
    let pathRuns = 0;
    const stop = effect(() => { pathname(); pathRuns++; });
    assert.equal(pathRuns, 1);
    navigate('/page?x=1#two'); // only the inner fragment moved
    assert.equal(hash(), '#two');
    assert.equal(pathRuns, 1, 'pathname consumer stayed asleep');
    stop();
});

test('hash mode: hashchange (external #edit) syncs the graph', () => {
    configure({ mode: 'hash' });
    navigate('/start');
    window.__setHash('/jumped?to=here');
    assert.equal(pathname(), '/jumped');
    assert.equal(query().get('to'), 'here');
});

test('hash mode: basePath is inert (the base lives before the #)', () => {
    configure({ mode: 'hash', basePath: '/app' });
    navigate('/users/1');
    assert.equal(window.location.hash, '#/users/1', 'no base prefix inside the fragment');
    assert.equal(pathname(), '/users/1');
});

// --- beforeNavigate: one synchronous slot -----------------------------------

test('guard: returning false cancels (no move, no history entry)', () => {
    navigate('/home');
    window.__resetCounts();
    beforeNavigate(() => false);
    navigate('/blocked');
    assert.equal(pathname(), '/home', 'navigation cancelled');
    assert.deepEqual(window.__counts(), { push: 0, replace: 0 });
});

test('guard: returning undefined proceeds', () => {
    beforeNavigate(() => undefined);
    navigate('/allowed');
    assert.equal(pathname(), '/allowed');
});

test('guard: returning a string redirects via replace', () => {
    navigate('/start');
    window.__resetCounts();
    beforeNavigate((to) => (to === '/secret' ? '/login' : undefined));
    navigate('/secret');
    assert.equal(pathname(), '/login', 'redirected');
    assert.equal(window.__counts().replace, 1, 'redirect used replaceState');
    assert.equal(window.__counts().push, 0, 'the cancelled target left no push');
});

test('guard: receives the target as its argument', () => {
    let seen = null;
    beforeNavigate((to) => { seen = to; });
    navigate('/inspect/me?q=1');
    assert.equal(seen, '/inspect/me?q=1');
});

test('guard: auth pattern (redirect all but the target) terminates', () => {
    // Guard sends everything to /login; navigating TO /login must proceed, or
    // the same-target collapse would loop.
    beforeNavigate((to) => (to === '/login' ? undefined : '/login'));
    navigate('/anywhere');
    assert.equal(pathname(), '/login');
});

test('guard: a ping-pong redirect fails closed with a loop error', () => {
    beforeNavigate((to) => (to === '/a' ? '/b' : '/a'));
    assert.throws(() => navigate('/a'), /redirect loop/);
});

test('guard: a throwing guard aborts but does not wedge the router', () => {
    navigate('/safe');
    beforeNavigate(() => { throw new Error('guard boom'); });
    assert.throws(() => navigate('/x'), /guard boom/);
    assert.equal(pathname(), '/safe', 'state untouched by the throwing guard');
    beforeNavigate(null); // clear
    navigate('/recovered');
    assert.equal(pathname(), '/recovered', 'router still works');
});

test('guard: the teardown clears the guard', () => {
    const off = beforeNavigate(() => false);
    navigate('/nope');
    assert.equal(pathname(), '/', 'blocked while installed');
    off();
    navigate('/yes');
    assert.equal(pathname(), '/yes', 'proceeds after teardown');
});

test('guard: setQuery inherits the guard (programmatic path)', () => {
    navigate('/list?a=1');
    beforeNavigate(() => false);
    setQuery({ a: 2 });
    assert.equal(query().get('a'), '1', 'setQuery cancelled by the guard');
});

test('guard: popstate (browser back) is observed, never cancelled', () => {
    navigate('/first');
    navigate('/second');
    beforeNavigate(() => false); // would cancel a programmatic nav
    window.__navigatePopstate('/back-target');
    assert.equal(pathname(), '/back-target', 'the URL already changed; we sync to truth');
});

test('guard: also applies in hash mode', () => {
    configure({ mode: 'hash' });
    navigate('/home');
    beforeNavigate(() => false);
    navigate('/blocked');
    assert.equal(pathname(), '/home');
});

// --- queryParamAll: multi-valued, surgical ----------------------------------

test('queryParamAll: returns all values for a repeated key', () => {
    navigate('/x?tag=a&tag=b&tag=c');
    assert.deepEqual(queryParamAll('tag')(), ['a', 'b', 'c']);
});

test('queryParamAll: absent key -> a stable frozen empty array', () => {
    navigate('/x?present=1');
    const first = queryParamAll('missing')();
    assert.deepEqual(first, []);
    assert.ok(Object.isFrozen(first));
    navigate('/y?present=2');
    assert.equal(queryParamAll('missing')(), first, 'same identity when still absent');
});

test('queryParamAll: memoized - same key, same node', () => {
    assert.equal(queryParamAll('tag'), queryParamAll('tag'));
});

test('queryParamAll: an unrelated key change does not wake it (custom equals)', () => {
    navigate('/x?tag=a&tag=b&page=1');
    const tags = queryParamAll('tag');
    let runs = 0;
    const stop = effect(() => { tags(); runs++; });
    assert.equal(runs, 1);
    navigate('/x?tag=a&tag=b&page=2'); // same tags, page moved
    assert.equal(runs, 1, 'array identity changed but values are equal -> asleep');
    navigate('/x?tag=a&tag=b&tag=c&page=2'); // tags grew
    assert.equal(runs, 2, 'woke exactly once, only when tag values changed');
    stop();
});

test('queryParamAll: value order is significant', () => {
    navigate('/x?tag=a&tag=b');
    const tags = queryParamAll('tag');
    let runs = 0;
    const stop = effect(() => { tags(); runs++; });
    assert.equal(runs, 1);
    navigate('/x?tag=b&tag=a'); // same set, different order
    assert.equal(runs, 2, 'order is part of the value');
    assert.deepEqual(tags(), ['b', 'a']);
    stop();
});

test('queryParamAll: oracle against URLSearchParams.getAll over the raw string', () => {
    for (const q of ['tag=a', 'tag=a&tag=b', 'x=1&tag=z&tag=y', 'nope=1', '']) {
        navigate('/o' + (q ? '?' + q : ''));
        const expected = new URLSearchParams(q).getAll('tag');
        assert.deepEqual(queryParamAll('tag')(), expected, `for "${q}"`);
    }
});

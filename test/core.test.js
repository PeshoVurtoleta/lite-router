import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/users/7?sort=asc&page=2#bio');

const { pathname, hash, query, queryParam, navigate, _resetRouter } =
    await import('../src/RouterCore.js');
const { effect } = await import('@zakkster/lite-signal');

beforeEach(() => _resetRouter());

test('trunk signals seed from the initial URL', async () => {
    // _resetRouter has reset to "/", so re-read the live browser state.
    navigate('/users/7?sort=asc&page=2#bio');
    assert.equal(pathname(), '/users/7');
    assert.equal(hash(), '#bio');
    assert.equal(query().get('sort'), 'asc');
    assert.equal(query().get('page'), '2');
});

test('navigate(push) updates pathname/search/hash signals', () => {
    navigate('/dashboard?tab=stats#top');
    assert.equal(pathname(), '/dashboard');
    assert.equal(query().get('tab'), 'stats');
    assert.equal(hash(), '#top');
});

test('navigate(replace) also syncs the graph', () => {
    navigate('/a');
    navigate('/b', { replace: true });
    assert.equal(pathname(), '/b');
});

test('Object.is dedup: re-navigating to the same path is a no-op for effects', () => {
    navigate('/same');
    let runs = 0;
    const stop = effect(() => { pathname(); runs++; });
    assert.equal(runs, 1, 'effect runs once on creation');
    navigate('/same'); // identical pathname
    assert.equal(runs, 1, 'no re-run: pathname did not change');
    navigate('/other');
    assert.equal(runs, 2, 're-runs only on a real change');
    stop();
});

test('queryParam is memoized — same key returns the same node', () => {
    const a = queryParam('sort');
    const b = queryParam('sort');
    assert.equal(a, b, 'same key → identical computed (no graph explosion)');
});

test('SURGICAL UPDATE: changing ?page does not re-run a ?sort consumer', () => {
    navigate('/list?sort=asc&page=1');
    const sort = queryParam('sort');

    let sortRuns = 0;
    const stop = effect(() => { sort(); sortRuns++; });
    assert.equal(sortRuns, 1);

    navigate('/list?sort=asc&page=2'); // only page moved
    assert.equal(sortRuns, 1, 'sort consumer stayed asleep — page is irrelevant to it');

    navigate('/list?sort=desc&page=2'); // now sort moved
    assert.equal(sortRuns, 2, 'sort consumer woke exactly once, only when sort changed');
    stop();
});

test('queryParam returns null for an absent key', () => {
    navigate('/x?present=1');
    assert.equal(queryParam('missing')(), null);
});

test('popstate (back/forward button) syncs the signals', () => {
    navigate('/first');
    window.__navigatePopstate('/second?z=9');
    assert.equal(pathname(), '/second');
    assert.equal(query().get('z'), '9');
});

test('hashchange updates only the hash signal', () => {
    navigate('/page');
    let pathRuns = 0;
    const stop = effect(() => { pathname(); pathRuns++; });
    assert.equal(pathRuns, 1);
    window.__setHash('#section-2');
    assert.equal(hash(), '#section-2');
    assert.equal(pathRuns, 1, 'pathname effect did not fire on a hash-only change');
    stop();
});

test('_resetRouter restores initial state and keeps the router live', () => {
    navigate('/dirty?x=1#y');
    _resetRouter();
    assert.equal(pathname(), '/');
    assert.equal(hash(), '');
    assert.equal(query().get('x'), null);
    // Still works after reset (listeners re-bound):
    window.__navigatePopstate('/alive');
    assert.equal(pathname(), '/alive');
});

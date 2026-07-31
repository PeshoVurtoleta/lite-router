// Every meaningful LR1/core behaviour, run in BOTH sync modes. The public
// signal API is identical across modes by contract - only the sync layer
// differs - so this battery runs once per mode from a single shared body.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const {
    pathname, hash, query, queryParam, queryObject,
    setQuery, navigate, configure, _resetRouter,
} = await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect } = await import('@zakkster/lite-signal');

const MODES = [
    { name: 'history', apply() {} },
    { name: 'hash', apply() { configure({ mode: 'hash' }); } },
];

for (const m of MODES) {
    const P = `[${m.name}]`;
    const reset = () => { _resetRouter(); m.apply(); };
    beforeEach(reset);

    test(`${P} navigate seeds pathname / query / hash`, () => {
        navigate('/users/7?sort=asc&page=2#bio');
        assert.equal(pathname(), '/users/7');
        assert.equal(query().get('sort'), 'asc');
        assert.equal(query().get('page'), '2');
        assert.equal(hash(), '#bio');
    });

    test(`${P} navigate(replace) also syncs the graph`, () => {
        navigate('/a');
        navigate('/b', { replace: true });
        assert.equal(pathname(), '/b');
    });

    test(`${P} re-navigating to the same URL is a no-op (Object.is gate)`, () => {
        navigate('/same');
        let runs = 0;
        const stop = effect(() => { pathname(); runs++; });
        assert.equal(runs, 1);
        navigate('/same');
        assert.equal(runs, 1, 'no re-run: nothing changed');
        navigate('/other');
        assert.equal(runs, 2, 'woke exactly once on a real change');
        stop();
    });

    test(`${P} duplicate navigate leaves ONE history entry (LR-04)`, () => {
        navigate('/dup');
        window.__resetCounts();
        navigate('/dup'); // identical - must not touch history
        assert.deepEqual(window.__counts(), { push: 0, replace: 0 });
        navigate('/next'); // real move - one push
        assert.equal(window.__counts().push, 1);
    });

    test(`${P} route() matches and extracts params`, () => {
        const user = route('/users/:id');
        navigate('/users/42');
        assert.deepEqual(user(), { id: '42' });
        navigate('/about');
        assert.equal(user(), null);
    });

    test(`${P} SURGICAL: changing ?page does not wake a ?sort consumer`, () => {
        navigate('/list?sort=asc&page=1');
        const sort = queryParam('sort');
        let runs = 0;
        const stop = effect(() => { sort(); runs++; });
        assert.equal(runs, 1);
        navigate('/list?sort=asc&page=2'); // only page moved
        assert.equal(runs, 1);
        navigate('/list?sort=desc&page=2'); // now sort moved
        assert.equal(runs, 2);
        stop();
    });

    test(`${P} setQuery preserves untouched keys, deletes on null`, () => {
        navigate('/x?a=1&b=2');
        setQuery({ b: 3 });
        assert.equal(query().get('a'), '1', 'a preserved');
        assert.equal(query().get('b'), '3', 'b updated + stringified');
        setQuery({ a: null });
        assert.equal(query().get('a'), null, 'a deleted');
        assert.equal(query().get('b'), '3');
    });

    test(`${P} setQuery keeps pathname and hash`, () => {
        navigate('/deep/path?x=1#frag');
        setQuery({ x: 2 });
        assert.equal(pathname(), '/deep/path');
        assert.equal(hash(), '#frag');
        assert.equal(query().get('x'), '2');
    });

    test(`${P} queryObject snapshots the query as a plain object`, () => {
        navigate('/x?a=1&b=2');
        assert.deepEqual(queryObject(), { a: '1', b: '2' });
    });

    test(`${P} queryParam returns null for an absent key`, () => {
        navigate('/x?present=1');
        assert.equal(queryParam('missing')(), null);
    });

    test(`${P} queryParam is memoized - same key, same node`, () => {
        assert.equal(queryParam('k'), queryParam('k'));
    });
}

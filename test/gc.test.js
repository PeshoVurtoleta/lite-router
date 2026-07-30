import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const { navigate, queryParam, _resetRouter } = await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect, stats } = await import('@zakkster/lite-signal');

beforeEach(() => _resetRouter());

const HAS_GC = typeof global.gc === 'function';

test('graph node count is flat across 50k navigations (no leak)', () => {
    const user = route('/users/:id');
    const sort = queryParam('sort');
    const stops = [
        effect(() => user()),
        effect(() => sort()),
    ];

    const before = stats().activeNodes;
    for (let i = 0; i < 50_000; i++) {
        navigate(`/users/${i}?sort=${i & 1 ? 'asc' : 'desc'}`);
    }
    const after = stats().activeNodes;

    assert.equal(after, before, 'no nodes accumulated — the graph is the same size it started');
    for (const s of stops) s();
});

test('queryParam cache does not grow when reusing keys', () => {
    const before = stats().activeNodes;
    for (let i = 0; i < 10_000; i++) {
        queryParam('sort'); // same key every time
        queryParam('page');
    }
    const after = stats().activeNodes;
    assert.equal(after - before, 2, 'exactly two cached computeds, regardless of call count');
});

test('steady-state navigation is near-zero-allocation (requires --expose-gc)', { skip: !HAS_GC && 'run with --expose-gc' }, () => {
    const user = route('/users/:id');
    const stop = effect(() => user());

    // Warm up the JIT and the lite-signal pools.
    for (let i = 0; i < 20_000; i++) navigate(`/users/${i}`);

    global.gc();
    const before = process.memoryUsage().heapUsed;

    const N = 200_000;
    for (let i = 0; i < N; i++) navigate(`/users/${i}`);

    global.gc();
    const after = process.memoryUsage().heapUsed;
    const deltaKB = (after - before) / 1024;
    const bytesPerNav = (after - before) / N;

    // The only per-navigation allocations are the regex match array + the
    // params object, both short-lived (collected by gc()). Signal propagation
    // itself is zero-alloc. Net retained growth must be negligible.
    assert.ok(
        deltaKB < 256,
        `retained heap grew by ${deltaKB.toFixed(1)} KB over ${N} navigations (~${bytesPerNav.toFixed(2)} B/nav retained); expected < 256 KB`
    );
    stop();
});

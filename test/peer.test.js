/**
 * Install-shape test — the X-PEER finding, made executable.
 *
 * `@zakkster/lite-signal` is a PEER dependency, not a runtime one, because a
 * signal graph is module-instance state: two copies of lite-signal are two
 * independent reactive graphs, and a signal from one does not drive an effect
 * from the other. This file proves both halves of that contract:
 *
 *   1. On a DUPLICATED tree (two lite-signal instances), a cross-graph effect
 *      NEVER re-runs — the silent freeze the peer declaration exists to prevent.
 *      A same-graph control re-runs, so the failure is graph identity, not a
 *      dead effect.
 *   2. On the real DEDUPED install, an app-side effect over the router's
 *      `pathname` DOES re-run on `navigate()` — router and app share one graph.
 *
 * Two independent instances are constructed in one process by importing the
 * same lite-signal file under distinct query strings, which defeats the ESM
 * module cache and re-evaluates the module (each evaluation owns its own
 * process-wide default registry) — exactly the shape of two un-deduped copies
 * in a consumer's `node_modules`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { installDOM } from './helpers/dom.js';

const require = createRequire(import.meta.url);
const signalUrl = pathToFileURL(require.resolve('@zakkster/lite-signal')).href;

const graphA = await import(signalUrl + '?copy=a');
const graphB = await import(signalUrl + '?copy=b');

test('two lite-signal instances are two disconnected graphs (the freeze)', () => {
    assert.notEqual(graphA, graphB, 'the query-string trick yielded two modules');

    const s = graphA.signal(0);          // signal owned by graph A
    let runs = 0;
    const stop = graphB.effect(() => { s(); runs++; }); // effect owned by graph B
    assert.equal(runs, 1, 'the effect runs once on creation');

    s.set(1);
    s.set(2);
    assert.equal(
        runs,
        1,
        'cross-graph effect never re-ran: A.set does not reach a B observer'
    );
    stop();
});

test('one lite-signal instance is one live graph (same-graph control)', () => {
    const s = graphA.signal(0);
    let runs = 0;
    const stop = graphA.effect(() => { s(); runs++; });
    assert.equal(runs, 1);

    s.set(1);
    assert.equal(runs, 2, 'same-graph effect re-ran on the same set() that froze cross-graph');
    stop();
});

test('DEDUPED install: the router shares the app-side graph', async () => {
    // The router imports `@zakkster/lite-signal` by bare specifier, resolving to
    // the one installed copy. An effect from that same copy must see navigate().
    installDOM('https://app.test/start');
    const { pathname, navigate, _resetRouter } = await import('../src/RouterCore.js');
    const { effect } = await import('@zakkster/lite-signal');
    _resetRouter();

    let runs = 0;
    const stop = effect(() => { pathname(); runs++; });
    assert.equal(runs, 1, 'effect runs once on creation');

    navigate('/moved');
    assert.equal(pathname(), '/moved');
    assert.equal(runs, 2, 'app-side effect woke on navigate: router and app are one graph');
    stop();
    _resetRouter();
});

test('MANIFEST: lite-signal is a peer + dev dependency, absent from dependencies', () => {
    const pkg = JSON.parse(
        readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')
    );
    const dep = '@zakkster/lite-signal';

    assert.ok(pkg.peerDependencies?.[dep], 'declared in peerDependencies');
    assert.ok(pkg.devDependencies?.[dep], 'declared in devDependencies so CI resolves');
    assert.equal(pkg.dependencies?.[dep], undefined, 'NOT a runtime dependency');
    assert.ok(pkg.files.includes('CHANGELOG.md'), 'CHANGELOG.md ships in the tarball');
});

/**
 * bench/bench.js — run with: node --expose-gc bench/bench.js  (npm run bench)
 *
 * Three things worth measuring for a reactive router:
 *   1. Match throughput     — how many navigations/sec the graph sustains.
 *   2. Retained alloc/nav   — does steady-state navigation leak heap?
 *   3. Surgical-update ratio— the actual selling point: how many downstream
 *                             consumers wake up per navigation vs a router that
 *                             re-runs every subscriber on every URL change.
 *
 * Exit code is always 0; the signal is the numbers. Ratios are stable across
 * machines even though absolute throughput is not.
 */

import { installDOM } from '../test/helpers/dom.js';
installDOM('https://app.test/');

const { navigate, queryParam, _resetRouter } = await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect, stats } = await import('@zakkster/lite-signal');

const hasGC = typeof global.gc === 'function';
const fmt = (n) => n.toLocaleString('en-US');

function bench(label, iterations, fn) {
    // warm up
    for (let i = 0; i < Math.min(iterations, 20_000); i++) fn(i);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < iterations; i++) fn(i);
    const t1 = process.hrtime.bigint();
    const ms = Number(t1 - t0) / 1e6;
    const opsPerSec = iterations / (ms / 1000);
    return { label, iterations, ms, opsPerSec };
}

// ── 1. Match throughput ───────────────────────────────────────────────
_resetRouter();
const user = route('/users/:id/posts/:postId');
const stopA = effect(() => user());
const r1 = bench('match /users/:id/posts/:postId (2 params)', 1_000_000, (i) =>
    navigate(`/users/${i}/posts/${i & 1023}`)
);
stopA();

_resetRouter();
const about = route('/about');
const stopB = effect(() => about());
const r2 = bench('match static /about (miss + hit)', 1_000_000, (i) =>
    navigate(i & 1 ? '/about' : '/elsewhere')
);
stopB();

// ── 2. Retained allocation per navigation ─────────────────────────────
let allocLine = 'retained alloc/nav: (run with --expose-gc for heap numbers)';
if (hasGC) {
    _resetRouter();
    const u = route('/users/:id');
    const stop = effect(() => u());
    for (let i = 0; i < 50_000; i++) navigate(`/users/${i}`); // warm
    global.gc();
    const before = process.memoryUsage().heapUsed;
    const N = 500_000;
    for (let i = 0; i < N; i++) navigate(`/users/${i}`);
    global.gc();
    const after = process.memoryUsage().heapUsed;
    stop();
    const perNav = (after - before) / N;
    allocLine = `retained alloc/nav: ${perNav.toFixed(3)} B  (${((after - before) / 1024).toFixed(1)} KB over ${fmt(N)} navigations)`;
}

// ── 3. Surgical-update ratio ──────────────────────────────────────────
// K independent widgets each read a DIFFERENT query param. We flip ONE param
// per navigation and count how many widget bodies actually re-ran.
const K = 16;
_resetRouter();
let liteWakeups = 0;
const params = [];
const stops = [];
for (let k = 0; k < K; k++) {
    const p = queryParam(`p${k}`);
    params.push(p);
    stops.push(effect(() => { p(); liteWakeups++; }));
}
liteWakeups = 0; // discard the initial creation runs
const FLIPS = 10_000;
const vals = new Array(K).fill(0);
for (let i = 0; i < FLIPS; i++) {
    const k = i % K;
    vals[k] = i; // change exactly ONE param's value this navigation
    const qs = vals.map((v, j) => `p${j}=${v}`).join('&');
    navigate(`/x?${qs}`);
}
for (const s of stops) s();

// A naive router re-runs every subscriber on every URL change:
const naiveWakeups = FLIPS * K;
const ratio = naiveWakeups / liteWakeups;

// ── Report ────────────────────────────────────────────────────────────
const results = { throughput: [r1, r2], allocLine, surgical: { K, FLIPS, liteWakeups, naiveWakeups, ratio } };

console.log('\n@zakkster/lite-router — benchmark\n' + '─'.repeat(60));
console.log(`node ${process.version} · ${process.platform}/${process.arch} · gc=${hasGC}\n`);

console.log('1. Match throughput');
for (const r of [r1, r2]) {
    console.log(`   ${r.label}`);
    console.log(`      ${fmt(Math.round(r.opsPerSec))} navigations/sec  (${r.ms.toFixed(0)} ms / ${fmt(r.iterations)})`);
}

console.log('\n2. Allocation');
console.log(`   ${allocLine}`);

console.log('\n3. Surgical updates  (' + K + ' widgets, one param flipped per nav)');
console.log(`   lite-router  woke ${fmt(liteWakeups)} widget bodies over ${fmt(FLIPS)} navigations`);
console.log(`   naive router would wake ${fmt(naiveWakeups)} (every widget, every nav)`);
console.log(`   → ${ratio.toFixed(1)}× fewer downstream re-runs`);
console.log('─'.repeat(60) + '\n');

// Machine-readable artifact for CI / README regeneration.
try {
    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(new URL('.', import.meta.url), { recursive: true });
    writeFileSync(
        new URL('./bench-results.json', import.meta.url),
        JSON.stringify(results, null, 2)
    );
    console.log('wrote bench/bench-results.json');
} catch { /* ignore */ }

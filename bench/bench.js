/**
 * bench/bench.js - run with: node --expose-gc bench/bench.js  (npm run bench)
 *
 * Bench protocol v3. Four things worth measuring for a reactive router, each
 * stamped with machine provenance so a number is attributable and a second
 * machine's run can be compared against this one:
 *   1. Match throughput      - navigations/sec, reported as a median over REPS
 *                              repetitions with the inter-quartile spread, so a
 *                              noisy sample is visible rather than averaged away.
 *   2. Retained alloc/nav    - does steady-state navigation leak heap?
 *   3. Surgical scaling curve- the selling point: wake-ups per navigation for
 *                              K = 1..100 independent widgets. The advantage
 *                              should scale ~linearly with the widget count.
 *
 * Exit code is always 0; the signal is the numbers. Absolute throughput is
 * machine-specific (hence provenance + the second-machine slot); the surgical
 * ratio is machine-independent and is the claim the README rests on.
 *
 * PROTOCOL v3 GATE (publish): two machines in `machines[]` - a throughput box
 * (M-series) and a small-regression box (Intel) - agreeing on the surgical
 * curve within noise. The artifact's source of truth is `machines[]`: one full
 * run per box, keyed by "cpu | platform/arch". A run MERGES - it replaces its
 * own key and appends a new box - so a second machine's `npm run bench` is
 * additive, never clobbering. Section 4 checks the surgical RATIOS agree across
 * every machine on record (liteWakeups is hardware-independent); that agreement
 * is the gate a release quotes before claiming the curve is cross-machine.
 */

import os from 'node:os';
import { installDOM } from '../test/helpers/dom.js';
installDOM('https://app.test/');

const { navigate, queryParam, _resetRouter, VERSION } = await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');
const { effect } = await import('@zakkster/lite-signal');

const hasGC = typeof global.gc === 'function';
const fmt = (n) => n.toLocaleString('en-US');

// ---- provenance ----------------------------------------------------------
async function liteSignalVersion() {
    try {
        const { readFileSync } = await import('node:fs');
        const url = new URL('../node_modules/@zakkster/lite-signal/package.json', import.meta.url);
        return JSON.parse(readFileSync(url, 'utf8')).version;
    } catch {
        return 'unknown';
    }
}

const cpus = os.cpus();
const provenance = {
    // ISO timestamp of the run. (Date is fine in a plain Node script; only the
    // deterministic-resume Workflow sandbox forbids it.)
    date: new Date().toISOString(),
    routerVersion: VERSION,
    liteSignal: await liteSignalVersion(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus[0] ? cpus[0].model.trim() : 'unknown',
    cores: cpus.length,
    totalMemGB: Math.round(os.totalmem() / 1024 ** 3),
    gc: hasGC,
};

// ---- statistics ----------------------------------------------------------
function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base + 1] !== undefined
        ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
        : sorted[base];
}

const IQR_FLAG_PCT = 15; // spread wider than this vs the median = noisy sample

/** Run `fn` `iterations` times, `reps` times over, and report median ops/sec + IQR. */
function benchReps(label, iterations, reps, fn) {
    for (let i = 0; i < Math.min(iterations, 20_000); i++) fn(i); // warm the JIT once
    const samples = [];
    for (let r = 0; r < reps; r++) {
        const t0 = process.hrtime.bigint();
        for (let i = 0; i < iterations; i++) fn(i);
        const t1 = process.hrtime.bigint();
        samples.push(iterations / (Number(t1 - t0) / 1e6 / 1000));
    }
    const sorted = samples.slice().sort((a, b) => a - b);
    const median = quantile(sorted, 0.5);
    const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
    const iqrPct = (iqr / median) * 100;
    return {
        label, iterations, reps,
        medianOpsPerSec: median,
        iqrPct,
        spreadFlag: iqrPct > IQR_FLAG_PCT,
    };
}

// ---- 1. Match throughput -------------------------------------------------
const REPS = 7;

_resetRouter();
const user = route('/users/:id/posts/:postId');
const stopA = effect(() => user());
const r1 = benchReps('match /users/:id/posts/:postId (2 params)', 1_000_000, REPS, (i) =>
    navigate(`/users/${i}/posts/${i & 1023}`)
);
stopA();

_resetRouter();
const about = route('/about');
const stopB = effect(() => about());
const r2 = benchReps('match static /about (miss + hit)', 1_000_000, REPS, (i) =>
    navigate(i & 1 ? '/about' : '/elsewhere')
);
stopB();

// ---- 2. Retained allocation per navigation -------------------------------
let alloc = null;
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
    alloc = { perNavBytes: (after - before) / N, N, totalKB: (after - before) / 1024 };
}

// ---- 3. Surgical scaling curve -------------------------------------------
// K independent widgets each read a DIFFERENT query param. We flip ONE param
// per navigation and count how many widget bodies actually re-ran. A naive
// router re-runs every subscriber on every URL change (FLIPS * K); lite-router
// wakes ~one per flip regardless of K, so the ratio tracks K.
function surgical(K, FLIPS) {
    _resetRouter();
    let wake = 0;
    const stops = [];
    for (let k = 0; k < K; k++) {
        const p = queryParam(`p${k}`);
        stops.push(effect(() => { p(); wake++; }));
    }
    wake = 0; // discard the initial creation runs
    const vals = new Array(K).fill(0);
    for (let i = 0; i < FLIPS; i++) {
        const k = i % K;
        vals[k] = i; // change exactly ONE param's value this navigation
        const qs = vals.map((v, j) => `p${j}=${v}`).join('&');
        navigate(`/x?${qs}`);
    }
    for (const s of stops) s();
    const naiveWakeups = FLIPS * K;
    return { K, FLIPS, liteWakeups: wake, naiveWakeups, ratio: naiveWakeups / wake };
}

const FLIPS = 10_000;
const surgicalCurve = [1, 8, 16, 50, 100].map((K) => surgical(K, FLIPS));

// This machine's complete run. Stable `key` = hardware + platform, so a re-run
// on the same box REPLACES its own entry while a different box APPENDS.
const thisRun = {
    key: `${provenance.cpu} | ${provenance.platform}/${provenance.arch}`,
    provenance,
    throughput: [r1, r2],
    alloc,
    surgicalCurve,
};

// ---- merge into the multi-machine artifact -------------------------------
// The protocol-v3 file's source of truth is `machines[]`: one full run per box.
// A run reads the prior file, drops any stale entry for its own key (and any
// legacy string entries from before this format), and re-inserts itself. This
// is what lets a second machine's `npm run bench` be additive, not clobbering.
const artifactURL = new URL('./bench-results.json', import.meta.url);
let machines = [];
try {
    const { readFileSync } = await import('node:fs');
    const prior = JSON.parse(readFileSync(artifactURL, 'utf8'));
    if (Array.isArray(prior.machines)) {
        machines = prior.machines.filter(
            (m) => m && typeof m === 'object' && m.key !== thisRun.key
        );
    }
} catch { /* no prior file, or unreadable - start fresh */ }
machines.push(thisRun);
machines.sort((a, b) => a.key.localeCompare(b.key)); // stable order across runs

// ---- cross-machine surgical-curve agreement (the publish gate) -----------
// liteWakeups is algorithm-only (hardware-independent), so the surgical RATIO
// must agree across machines to within noise; throughput may differ freely.
// Divergence beyond tolerance means the machines disagree on the core claim -
// a real regression, not measurement scatter.
const RATIO_TOL_PCT = 1;
function surgicalAgreement(all) {
    if (all.length < 2) return { machines: all.length, gate: 'pending-second-machine', perK: [] };
    const Ks = all[0].surgicalCurve.map((s) => s.K);
    const perK = Ks.map((K) => {
        const ratios = all.map((m) => {
            const row = m.surgicalCurve.find((s) => s.K === K);
            return row ? row.ratio : NaN;
        });
        const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
        const maxDevPct = Math.max(...ratios.map((r) => Math.abs(r - mean) / mean * 100));
        return { K, ratios, maxDevPct, agree: maxDevPct <= RATIO_TOL_PCT };
    });
    return {
        machines: all.length,
        tolerancePct: RATIO_TOL_PCT,
        gate: perK.every((p) => p.agree) ? 'PASS' : 'FAIL',
        perK,
    };
}
const agreement = surgicalAgreement(machines);

const results = { protocol: 3, generated: provenance.date, machines, agreement };

// ---- Report --------------------------------------------------------------
const RULE = '-'.repeat(64);
console.log('\n@zakkster/lite-router - benchmark (protocol v3)\n' + RULE);
console.log(`${provenance.cpu} - ${provenance.cores} cores - ${provenance.totalMemGB} GB`);
console.log(`node ${provenance.node} - ${provenance.platform}/${provenance.arch} - gc=${hasGC} - router ${provenance.routerVersion} - lite-signal ${provenance.liteSignal}`);
console.log(`${provenance.date}\n`);

console.log(`1. Match throughput  (median of ${REPS} reps, IQR spread flagged > ${IQR_FLAG_PCT}%)`);
for (const r of [r1, r2]) {
    const flag = r.spreadFlag ? '  [!] NOISY' : '';
    console.log(`   ${r.label}`);
    console.log(`      ${fmt(Math.round(r.medianOpsPerSec))} navigations/sec  (IQR ${r.iqrPct.toFixed(1)}%)${flag}`);
}

console.log('\n2. Allocation');
console.log(alloc
    ? `   retained alloc/nav: ${alloc.perNavBytes.toFixed(3)} B  (${alloc.totalKB.toFixed(1)} KB over ${fmt(alloc.N)} navigations)`
    : '   (run with --expose-gc for heap numbers)');

console.log('\n3. Surgical scaling curve  (one param flipped per nav)');
console.log('   widgets |  lite wakeups |  naive wakeups |   ratio');
console.log('   --------+---------------+----------------+---------');
for (const s of surgicalCurve) {
    console.log(
        `   ${String(s.K).padStart(7)} | ${fmt(s.liteWakeups).padStart(13)} | ${fmt(s.naiveWakeups).padStart(14)} | ${s.ratio.toFixed(1).padStart(6)}x`
    );
}

console.log('\n4. Cross-machine gate  (surgical ratios, tol ' + RATIO_TOL_PCT + '%)');
console.log(`   machines on record: ${machines.map((m) => m.key).join('  +  ')}`);
if (agreement.gate === 'pending-second-machine') {
    console.log('   [ ] PENDING - one machine stamped; run on a second box to close the gate.');
} else {
    for (const p of agreement.perK) {
        console.log(`   K=${String(p.K).padStart(3)}  ratios ${p.ratios.map((r) => r.toFixed(1)).join(' / ')}  maxdev ${p.maxDevPct.toFixed(2)}%  ${p.agree ? 'ok' : '[!] DIVERGES'}`);
    }
    console.log(`   gate: ${agreement.gate}`);
}
console.log(RULE + '\n');

// Machine-readable artifact for CI / README regeneration.
try {
    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(new URL('.', import.meta.url), { recursive: true });
    writeFileSync(artifactURL, JSON.stringify(results, null, 2));
    console.log(`wrote bench/bench-results.json (${machines.length} machine${machines.length === 1 ? '' : 's'})`);
} catch { /* ignore */ }

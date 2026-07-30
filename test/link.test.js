import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM, makeAnchor, clickEvent } from './helpers/dom.js';

installDOM('https://app.test/');

const { pathname, query, _resetRouter } = await import('../src/RouterCore.js');
const { interceptLinks } = await import('../src/LinkInterceptor.js');

let teardown = null;
beforeEach(() => {
    _resetRouter();
    if (teardown) teardown();
    teardown = interceptLinks(document.body);
});

// The interceptor listens on document.body; we drive it by dispatching clicks.
function click(anchor, overrides) {
    document.body.dispatchEvent('click', clickEvent(anchor, overrides));
}

test('internal link is hijacked and routed', () => {
    click(makeAnchor('/dashboard?tab=stats'));
    assert.equal(pathname(), '/dashboard');
    assert.equal(query().get('tab'), 'stats');
});

test('internal link preserves pathname + search + hash', () => {
    const ev = clickEvent(makeAnchor('/u/9?x=1#frag'));
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, true, 'we called preventDefault');
    assert.equal(pathname(), '/u/9');
});

test('external origin is left to the browser', () => {
    const ev = clickEvent(makeAnchor('https://evil.test/phish'));
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
    assert.equal(pathname(), '/', 'no navigation happened');
});

test('modifier keys bypass interception', () => {
    for (const mod of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
        const ev = clickEvent(makeAnchor('/x'), { [mod]: true });
        document.body.dispatchEvent('click', ev);
        assert.equal(ev.defaultPrevented, false, `${mod} should pass through`);
    }
});

test('non-left click (middle/right) bypasses', () => {
    const ev = clickEvent(makeAnchor('/x'), { button: 1 });
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
});

test('target="_blank" bypasses', () => {
    const ev = clickEvent(makeAnchor('/x', { target: '_blank' }));
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
});

test('download attribute bypasses', () => {
    const ev = clickEvent(makeAnchor('/file.zip', { download: true }));
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
});

test('mailto: and tel: bypass', () => {
    for (const href of ['mailto:a@b.com', 'tel:+359888']) {
        const ev = clickEvent(makeAnchor(href));
        document.body.dispatchEvent('click', ev);
        assert.equal(ev.defaultPrevented, false, `${href} should pass through`);
    }
});

test('already-defaultPrevented event is respected', () => {
    const ev = clickEvent(makeAnchor('/x'), { defaultPrevented: true });
    document.body.dispatchEvent('click', ev);
    assert.equal(pathname(), '/', 'another handler already claimed it');
});

test('click not on an anchor is ignored', () => {
    const div = { tagName: 'DIV', parentNode: null, closest: () => null };
    const ev = clickEvent(div);
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
});

test('SVG anchor (no origin property) safely bails', () => {
    const svgA = makeAnchor('/x');
    delete svgA.origin; // SVGAElement has no .origin
    const ev = clickEvent(svgA);
    document.body.dispatchEvent('click', ev);
    assert.equal(ev.defaultPrevented, false);
});

test('teardown removes the listener', () => {
    teardown();
    teardown = null;
    const ev = clickEvent(makeAnchor('/should-not-route'));
    document.body.dispatchEvent('click', ev);
    assert.equal(pathname(), '/', 'listener was removed');
});

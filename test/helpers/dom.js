/**
 * Minimal DOM shim — just the surface lite-router actually touches.
 * No jsdom, no dependencies. Install BEFORE importing any router module
 * (RouterCore reads `window.location` at module-eval time).
 *
 *   import { installDOM } from './helpers/dom.js';
 *   installDOM('https://app.test/');
 *   const { navigate } = await import('../src/RouterCore.js');
 */

const ORIGIN = 'https://app.test';

class FakeEventTarget {
    constructor() {
        this._listeners = new Map();
    }
    addEventListener(type, fn) {
        let set = this._listeners.get(type);
        if (!set) this._listeners.set(type, (set = new Set()));
        set.add(fn);
    }
    removeEventListener(type, fn) {
        this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(type, event = {}) {
        const set = this._listeners.get(type);
        if (set) for (const fn of [...set]) fn(event);
    }
}

/**
 * Install a fresh fake `window`/`document` onto globalThis.
 * @param {string} startUrl absolute URL to seed location with
 */
export function installDOM(startUrl = `${ORIGIN}/`) {
    const win = new FakeEventTarget();
    let url = new URL(startUrl);

    const location = {
        get pathname() { return url.pathname; },
        get search() { return url.search; },
        get hash() { return url.hash; },
        get origin() { return url.origin; },
        get href() { return url.href; },
    };

    let pushCount = 0;
    let replaceCount = 0;

    const history = {
        pushState(_state, _title, to) { pushCount++; url = new URL(to, url); },
        replaceState(_state, _title, to) { replaceCount++; url = new URL(to, url); },
        back() {},
        forward() {},
    };

    win.location = location;
    win.history = history;

    // Test-only escape hatch: jump location + fire popstate, simulating the
    // back/forward button (which `history.back()` can't do synchronously here).
    win.__navigatePopstate = (to) => {
        url = new URL(to, url);
        win.dispatchEvent('popstate', {});
    };
    // Test-only: change just the hash and fire `hashchange`. In hash mode the
    // fragment IS the app URL, so `__setHash('/a?b=c')` seeds the whole route.
    win.__setHash = (h) => {
        url = new URL(url.pathname + url.search + (h.startsWith('#') ? h : `#${h}`), url);
        win.dispatchEvent('hashchange', {});
    };
    // Test-only: history-call counters, to prove the unchanged-URL no-op (LR-04).
    win.__counts = () => ({ push: pushCount, replace: replaceCount });
    win.__resetCounts = () => { pushCount = 0; replaceCount = 0; };

    globalThis.window = win;
    globalThis.history = history;
    globalThis.document = { body: makeElement('body') };
    return win;
}

/** Build a fake element with the bits LinkInterceptor reads. */
function makeElement(tag) {
    const el = new FakeEventTarget();
    el.tagName = tag.toUpperCase();
    el.parentNode = null;
    el.closest = function (sel) {
        let node = this;
        while (node) {
            if (sel === 'a' && node.tagName === 'A') return node;
            node = node.parentNode;
        }
        return null;
    };
    return el;
}

/**
 * Build a fake <a> element resolving href against the current origin, exposing
 * the URL-interface props LinkInterceptor uses (origin/pathname/search/hash/
 * protocol/target), plus attributes.
 */
export function makeAnchor(href, { target = '', download = false } = {}) {
    const a = makeElement('a');
    const u = new URL(href, `${ORIGIN}/`);
    a.origin = u.origin;
    a.pathname = u.pathname;
    a.search = u.search;
    a.hash = u.hash;
    a.protocol = u.protocol;
    a.target = target;
    a._download = download;
    a.hasAttribute = (name) => name === 'download' && a._download;
    return a;
}

/** Build a click event whose `target` is `el`. Defaults to a plain left-click. */
export function clickEvent(el, overrides = {}) {
    const ev = {
        target: el,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...overrides,
    };
    return ev;
}

export { ORIGIN };

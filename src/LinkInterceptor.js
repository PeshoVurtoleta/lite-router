import { navigate } from './RouterCore.js';

/**
 * Opt-in global link interceptor. Delegates a single `click` listener on `root`
 * and routes same-origin `<a>` clicks through {@link navigate}, so plain
 * anchors behave like SPA links with no per-link wiring.
 *
 * Left to the browser: modified clicks (Ctrl/Meta/Shift/Alt), non-left buttons,
 * already-`defaultPrevented` events, cross-origin links, `target="_blank"`,
 * `download`, and `mailto:`/`tel:`. SVG `<a>` (no `.origin`) is ignored safely.
 *
 * @param {EventTarget} [root=document.body] Element to attach the delegated
 *        listener to.
 * @returns {() => void} Teardown that removes the listener. In SSR/no-DOM
 *        environments this is a no-op.
 *
 * @example
 *   const stop = interceptLinks();      // whole document
 *   // ...later, e.g. on unmount:
 *   stop();
 */
export function interceptLinks(root = document.body) {
    if (typeof window === 'undefined') return () => {};

    const handler = (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (e.button !== 0 || e.defaultPrevented) return;

        const link = e.target.closest('a');

        // Note: SVGAElement does not have an origin property. We safely bail.
        if (!link || typeof link.origin === 'undefined') return;
        if (link.origin !== window.location.origin) return;
        if (link.target === '_blank' || link.hasAttribute('download')) return;
        if (link.protocol === 'mailto:' || link.protocol === 'tel:') return;

        e.preventDefault();
        navigate(link.pathname + link.search + link.hash);
    };

    root.addEventListener('click', handler);

    // Provide a teardown method to prevent memory leaks in SPAs
    return () => root.removeEventListener('click', handler);
}
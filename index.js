/**
 * @zakkster/lite-router
 * Zero-GC, sub-2KB SPA router for the lite-signal ecosystem.
 */

// Export the Trunk Signals and Navigation
export {
    VERSION,
    pathname,
    hash,
    query,
    queryParam,
    navigate,
    _resetRouter // @internal test-isolation utility
} from './src/RouterCore.js';

// Export the Route Factory
export { route } from './src/RouteFactory.js';

// Export the DOM Interceptor
export { interceptLinks } from './src/LinkInterceptor.js';
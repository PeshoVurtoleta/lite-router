/**
 * @zakkster/lite-router
 * Zero-GC, sub-2KB SPA router for the lite-signal ecosystem.
 */

// Trunk signals, query readers/writers, navigation, and configuration.
export {
    VERSION,
    pathname,
    hash,
    query,
    queryParam,
    queryParamAll,
    queryObject,
    navigate,
    setQuery,
    beforeNavigate,
    configure
} from './src/RouterCore.js';

// Export the Route Factory
export { route } from './src/RouteFactory.js';

// Export the DOM Interceptor
export { interceptLinks } from './src/LinkInterceptor.js';

// `_resetRouter` is a test-isolation utility, exported from the
// `@zakkster/lite-router/testing` subpath — deliberately not on this barrel.

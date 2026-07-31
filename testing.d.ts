/**
 * @zakkster/lite-router/testing
 * Test-isolation helpers, kept off the main barrel.
 */

/**
 * Reset the module to its initial state: clears the `queryParam` cache and all
 * configuration (`basePath`, virtual URL, the navigation lock), resets the
 * trunk signals to `'/'` / `''` / `''`, and re-binds the window listeners.
 * Safe to call repeatedly; the router remains live afterwards.
 */
export function _resetRouter(): void;

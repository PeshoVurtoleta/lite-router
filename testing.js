/**
 * @zakkster/lite-router/testing
 *
 * Test-isolation helpers, kept off the main barrel so they never reach an app
 * bundle. lite-signal's default registry is a process-wide singleton, so test
 * files that import the router's trunk signals share them; `_resetRouter`
 * restores a clean slate between tests (clears the queryParam cache and all
 * configuration, resets the trunk signals, re-binds the window listeners).
 */

export { _resetRouter } from './src/RouterCore.js';

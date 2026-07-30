import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDOM } from './helpers/dom.js';

installDOM('https://app.test/');

const { navigate, _resetRouter } = await import('../src/RouterCore.js');
const { route } = await import('../src/RouteFactory.js');

beforeEach(() => _resetRouter());

test('static route matches and returns an empty params object', () => {
    const about = route('/about');
    navigate('/about');
    assert.deepEqual(about(), {});
    navigate('/contact');
    assert.equal(about(), null);
});

test('static route returns the SAME frozen object across matches (no churn)', () => {
    const about = route('/about');
    navigate('/about');
    const first = about();
    navigate('/about?x=1'); // pathname unchanged → still cached; force a recompute path
    navigate('/elsewhere');
    navigate('/about');
    const second = about();
    assert.equal(first, second, 'EMPTY_PARAMS identity is stable → downstream effects stay quiet');
    assert.ok(Object.isFrozen(first));
});

test('single param', () => {
    const r = route('/users/:id');
    navigate('/users/42');
    assert.deepEqual(r(), { id: '42' });
});

test('multiple params', () => {
    const r = route('/users/:id/posts/:postId');
    navigate('/users/7/posts/99');
    assert.deepEqual(r(), { id: '7', postId: '99' });
});

test('params are URL-decoded', () => {
    const r = route('/search/:q');
    navigate('/search/hello%20world');
    assert.deepEqual(r(), { q: 'hello world' });
});

test('malformed percent-encoding falls back to the raw segment (no throw)', () => {
    const r = route('/x/:v');
    navigate('/x/%E0%A4%A'); // invalid UTF-8 sequence → decodeURIComponent throws
    assert.deepEqual(r(), { v: '%E0%A4%A' });
});

test('REGEX ESCAPING: a literal dot is not a wildcard', () => {
    const r = route('/v1.0/status');
    navigate('/v1.0/status');
    assert.deepEqual(r(), {}, 'exact literal matches');
    navigate('/v1x0/status');
    assert.equal(r(), null, 'the "." did NOT match an arbitrary char');
});

test('REGEX ESCAPING: literal suffix around a param', () => {
    const r = route('/files/:name.json');
    navigate('/files/report.json');
    assert.deepEqual(r(), { name: 'report' });
    navigate('/files/report.txt');
    assert.equal(r(), null);
});

test('trailing slash is optional', () => {
    const r = route('/team');
    navigate('/team/');
    assert.deepEqual(r(), {});
    navigate('/team');
    assert.deepEqual(r(), {});
});

test('a param requires at least one character', () => {
    const r = route('/u/:id');
    navigate('/u/');
    assert.equal(r(), null, '/u/ does not satisfy :id');
});

test('catch-all matches everything', () => {
    const r = route('*');
    navigate('/literally/anything?x=1');
    assert.deepEqual(r(), {});
    navigate('/');
    assert.deepEqual(r(), {});
});

test('a param does not cross a slash boundary', () => {
    const r = route('/a/:seg');
    navigate('/a/b/c');
    assert.equal(r(), null, ':seg matches [^/]+ only');
});

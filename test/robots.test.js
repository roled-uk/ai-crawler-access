import assert from 'node:assert/strict';
import test from 'node:test';
import { matchRobots, normalise, parseRobots } from '../src/robots.js';

const check = (text, token, path) => matchRobots(parseRobots(text), token, path);

// RFC 9309 sections 5.1 and 5.2, with the apparent section 5.2 URI typo corrected.
const simple = `User-Agent: *
Disallow: *.gif$
Disallow: /example/
Allow: /publications/

User-Agent: foobot
Disallow:/
Allow:/example/page.html
Allow:/example/allowed.gif

User-Agent: barbot
User-Agent: bazbot
Disallow: /example/page.html

User-Agent: quxbot`;

test('RFC simple example: groups, wildcards, anchors and an empty final group', () => {
  for (const [token, path, allowed] of [
    ['otherbot', '/image.gif', false], ['otherbot', '/image.gif?size=small', true],
    ['otherbot', '/example/page', false], ['otherbot', '/publications/page', true],
    ['foobot', '/example/page.html', true], ['foobot', '/example/allowed.gif', true],
    ['foobot', '/other', false], ['barbot', '/example/page.html', false],
    ['bazbot', '/example/page.html', false], ['barbot', '/other', true],
    ['quxbot', '/example/page.html', true]
  ]) assert.equal(check(simple, token, path).allowed, allowed, `${token} ${path}`);
  assert.equal(check(simple, 'otherbot', '/image.gif').group, '*');
  assert.equal(check(simple, 'foobot', '/other').groupType, 'specific');
  assert.equal(check(simple, 'foobot', '/other').rule.line, 7);
});

test('RFC longest match and allow wins equal-length ties in either order', () => {
  const longest = 'User-agent: foobot\nAllow: /example/page/\nDisallow: /example/page/disallowed.gif';
  assert.equal(check(longest, 'foobot', '/example/page/disallowed.gif').allowed, false);
  assert.equal(check(longest, 'foobot', '/example/page/other.gif').allowed, true);
  for (const rules of ['Allow: /same\nDisallow: /same', 'Disallow: /same\nAllow: /same']) {
    assert.equal(check(`User-agent: *\n${rules}`, 'ExampleBot', '/same').rule.type, 'allow');
  }
});

test('RFC merged groups, case-insensitive tokens and fallback only without a specific group', () => {
  const text = 'user-agent: *\ndisallow: /\nuser-agent: ExampleBot\ndisallow: /foo\ndisallow: /bar\nuser-agent: EXAMPLEBOT\ndisallow: /baz';
  for (const path of ['/foo', '/bar', '/baz']) assert.equal(check(text, 'examplebot', path).allowed, false);
  assert.deepEqual(check(text, 'examplebot', '/baz').groupLines, [3, 6]);
  assert.equal(check(text, 'examplebot', '/other').allowed, true);
  assert.equal(check(text, 'otherbot', '/other').allowed, false);
  assert.equal(check(text, 'Example', '/foo').groupType, 'wildcard');
  assert.equal(check('User-agent: *\nDisallow: /\nUser-agent: ExampleBot', 'ExampleBot', '/').allowed, true);
  assert.equal(check('User-agent: ExampleBot\nDisallow: /', 'OtherBot', '/').group, null);
  assert.equal(check('', 'ExampleBot', '/').allowed, true);
});

test('RFC percent encoding examples and literal percent-encoded wildcard characters', () => {
  for (const [pattern, path] of [
    ['/foo/bar?baz=quz', '/foo/bar?baz=quz'],
    ['/foo/bar?baz=https%3A%2F%2Fexample.com', '/foo/bar?baz=https%3a%2f%2fexample.com'],
    ['/foo/bar/ツ', '/foo/bar/%E3%83%84'],
    ['/foo/bar/%E3%83%84', '/foo/bar/ツ'],
    ['/foo/bar/baz', '/foo/bar/%62%61%7A'],
    ['/foo/bar/%62%61%7A', '/foo/bar/baz'],
    ['/path/file-with-a-%2A.html', '/path/file-with-a-*.html'],
    ['/path/foo-%24', '/path/foo-$']
  ]) assert.equal(check(`User-agent: *\nDisallow: ${pattern}`, 'ExampleBot', path).allowed, false, pattern);
  assert.equal(check('User-agent: *\nDisallow: /foo%2Fbar', 'ExampleBot', '/foo/bar').allowed, true);
  assert.equal(check('User-agent: *\nDisallow: /Case', 'ExampleBot', '/case').allowed, true);
  assert.equal(check('User-agent: *\nDisallow: /a%2Ab', 'ExampleBot', '/axxb').allowed, true);
  assert.equal(normalise('/%7e/%2f/%25/ツ'), '/~/%2F/%25/%E3%83%84');
});

test('wildcards match zero or many characters; anchored rules must reach the end', () => {
  const text = 'User-agent: *\nDisallow: /this/*/exactly$';
  assert.equal(check(text, 'ExampleBot', '/this//exactly').allowed, false);
  assert.equal(check(text, 'ExampleBot', '/this/one/two/exactly').allowed, false);
  assert.equal(check(text, 'ExampleBot', '/this/one/exactly/more').allowed, true);
  assert.equal(check('User-agent: *\nDisallow: /a*ab$', 'ExampleBot', '/aaab').allowed, false);
  assert.equal(check('User-agent: *\nDisallow: /a$', 'ExampleBot', '/ab').allowed, true);
  assert.equal(check('User-agent: *\nDisallow: /a$', 'ExampleBot', '/a').allowed, false);
  assert.equal(check('User-agent: *\nDisallow: /\nAllow: /long*', 'ExampleBot', '/longer').allowed, true);
});

test('comments, BOM, line endings, unknown records, sitemaps and crawl-delay', () => {
  const robots = parseRobots('\uFEFF# comment\rUSER-AGENT : ExampleBot\r\nSitemap: https://example.org/map.xml\nX-unknown: anything\nuser-agent: OtherBot\nDisallow: /secret # comment\nCrawl-delay: 1.5\nSitemap: https://example.net/map.xml');
  assert.equal(robots.groups.length, 1);
  assert.deepEqual(robots.groups[0].agents, ['ExampleBot', 'OtherBot']);
  assert.equal(robots.groups[0].rules[0].pattern, '/secret');
  assert.deepEqual(robots.sitemaps, [{ url: 'https://example.org/map.xml', line: 3 }, { url: 'https://example.net/map.xml', line: 8 }]);
  assert.deepEqual(matchRobots(robots, 'OtherBot', '/secret').crawlDelays, [{ value: 1.5, line: 7 }]);
  assert.equal(robots.unparsed.length, 0);
  const extensions = parseRobots('User-agent: ExampleBot\nCrawl-delay: 2\nX-extension-123: ignored\nUser-agent: OtherBot\nDisallow: /secret');
  assert.equal(extensions.groups.length, 1);
  assert.equal(matchRobots(extensions, 'ExampleBot', '/secret').allowed, false);
  assert.deepEqual(extensions.unparsed, []);
});

test('unparseable lines are noted while valid rules still apply', () => {
  const robots = parseRobots('broken\nUser-agent: ExampleBot\nDisallow: relative\nAllow: /has space\nCrawl-delay: slow\nSitemap:\nDisallow: /secret\nAllow: /secret/public');
  assert.deepEqual(robots.unparsed.map(item => item.line), [1, 3, 4, 5, 6]);
  assert.equal(matchRobots(robots, 'ExampleBot', '/secret').allowed, false);
  assert.equal(matchRobots(robots, 'ExampleBot', '/secret/public').allowed, true);
  assert.equal(parseRobots('User-agent: ExampleBot\nDisallow: /ok\nAllow: /bad\u0000').unparsed.length, 1);
});

test('empty patterns and orphan rules do not block, and robots.txt is implicitly allowed', () => {
  assert.equal(check('Disallow: /\nUser-agent: ExampleBot\nDisallow:\nAllow:', 'ExampleBot', '/').allowed, true);
  const result = check('User-agent: *\nDisallow: /', 'ExampleBot', '/robots.txt');
  assert.equal(result.allowed, true);
  assert.equal(result.rule, null);
  assert.match(result.reason, /implicitly allowed/);
});

test('versioned or URL user-agents are ignored without leaking their rules into a valid group', () => {
  for (const agent of ['ExampleBot/1.1', 'https://example.com/bot', 'Example Bot', '']) {
    const text = `User-agent: *\nDisallow: /secret\nUser-agent: ${agent}\nDisallow: /`;
    assert.equal(check(text, 'ExampleBot', '/').allowed, true);
    assert.equal(check(text, 'ExampleBot', '/secret').allowed, false);
    assert.equal(parseRobots(text).warnings[0].code, 'invalid-agent');
  }
});

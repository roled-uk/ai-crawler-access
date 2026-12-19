import assert from 'node:assert/strict';
import test from 'node:test';
import { HELP, parseOptions, run } from '../src/cli.js';
import { CRAWLERS } from '../src/crawlers.js';

function capture({ text = 'User-agent: *\nAllow: /', tty = false, env = {}, readFile, fetchImpl } = {}) {
  let out = '';
  let err = '';
  const dependencies = {
    stdout: { isTTY: tty, write: value => { out += value; } },
    stderr: { write: value => { err += value; } }, env,
    readFile: readFile || (async () => ({ kind: 'file', policy: 'rules', text, truncated: false })),
    fetchImpl: fetchImpl || (async () => new Response(text))
  };
  return { invoke: args => run(args, dependencies), output: () => out, error: () => err };
}

test('help has two examples, all options, defaults and exit codes; works without a URL', async () => {
  for (const flag of ['--help', '-h']) {
    const cli = capture();
    assert.equal(await cli.invoke([flag]), 0);
    assert.equal(cli.output(), HELP);
    assert.equal(cli.error(), '');
  }
  assert.match(HELP, /https:\/\/example.com/);
  for (const flag of ['--path', '--purpose', '--crawler', '--fail-on', '--json', '--markdown', '--timeout', '--no-colour', '--robots-file']) assert.ok(HELP.includes(flag));
  const options = parseOptions(['https://example.com/path']);
  assert.equal(options.site, 'https://example.com');
  assert.deepEqual(options.paths, ['/']);
  assert.equal(options.timeout, 10000);
  assert.equal(options.failOn, 'none');
});

test('repeatable paths, purposes and crawlers, equals syntax and local-file-only mode', () => {
  const options = parseOptions(['--robots-file=robots.txt', '--path', '/one', '--path=/two?q=value', '--path', '/', '--purpose', 'training', '--purpose=search', '--crawler', 'ExampleBot', '--crawler=OtherBot', '--timeout=500', '--fail-on=allowed', '--json', '--no-colour']);
  assert.deepEqual(options.paths, ['/', '/one', '/two?q=value']);
  assert.deepEqual(options.purposes, ['training', 'search']);
  assert.deepEqual(options.crawlers, ['ExampleBot', 'OtherBot']);
  assert.equal(options.robotsFile, 'robots.txt');
  assert.equal(options.site, undefined);
  assert.equal(options.timeout, 500);
  assert.equal(options.json, true);
  assert.equal(options.noColour, true);
  assert.equal(parseOptions(['--', 'https://example.org']).site, 'https://example.org');
});

test('invalid options produce code 2, no stdout, and a useful stderr error', async () => {
  for (const args of [
    [], ['--unknown'], ['--json=yes'], ['--robots-file'], ['--robots-file='],
    ['https://example.com', '--path'], ['https://example.com', '--path', '--json'],
    ['https://example.com', '--purpose', 'other'], ['https://example.com', '--fail-on', 'other'],
    ['https://example.com', '--timeout', '0'], ['https://example.com', '--timeout', '-1'],
    ['https://example.com', '--timeout', '1.5'], ['https://example.com', '--timeout', 'abc'],
    ['https://example.com', '--timeout', '2147483648'], ['https://example.com', '--path', 'relative'],
    ['https://example.com', '--path', '/has space'], ['https://example.com', '--path', '/path#fragment'],
    ['https://example.com', '--crawler', 'ExampleBot/1.1'], ['https://example.com', '--crawler', 'https://example.org'],
    ['https://example.com', '--json', '--markdown'], ['https://example.com', 'https://example.org'],
    ['file:robots.txt'], ['example.com']
  ]) {
    const cli = capture();
    assert.equal(await cli.invoke(args), 2, args.join(' '));
    assert.equal(cli.output(), '');
    assert.match(cli.error(), /^Error: .+\n$/);
  }
});

test('local file bypasses fetch and the optional site is only used for display', async () => {
  let file;
  const cli = capture({
    fetchImpl: async () => { assert.fail('Local mode must not fetch'); },
    readFile: async path => {
      file = path;
      return { kind: 'file', policy: 'rules', text: 'User-agent: *\nDisallow: /', truncated: false };
    }
  });
  assert.equal(await cli.invoke(['https://example.org/ignored', '--robots-file', 'robots.txt', '--crawler', 'ExampleBot', '--json']), 0);
  assert.equal(file, 'robots.txt');
  const result = JSON.parse(cli.output());
  assert.equal(result.site, 'https://example.org');
  assert.equal(result.crawlers.length, 1);
  assert.equal(result.crawlers[0].token, 'ExampleBot');
  assert.equal(result.results[0].allowed, false);
  assert.equal(result.results[0].group, '*');
  assert.equal(result.results[0].rule.line, 2);
  assert.equal(cli.error(), '');
});

test('fail-on exits 0 or 1 for both allowed and blocked reports; default is informational', async () => {
  for (const [text, policy, expected] of [
    ['Allow: /', 'none', 0], ['Disallow: /', 'none', 0],
    ['Allow: /', 'allowed', 1], ['Disallow: /', 'allowed', 0],
    ['Allow: /', 'blocked', 0], ['Disallow: /', 'blocked', 1]
  ]) {
    const cli = capture({ text: `User-agent: *\n${text}` });
    assert.equal(await cli.invoke(['--robots-file', 'robots.txt', '--crawler', 'ExampleBot', '--fail-on', policy]), expected);
    assert.match(cli.output(), /Verdict/);
    assert.equal(cli.error(), '');
  }
  const partial = capture({ text: 'User-agent: *\nDisallow: /secret' });
  assert.equal(await partial.invoke(['https://example.com', '--path', '/secret', '--fail-on', 'blocked']), 1);
});

test('purpose and crawler filters combine and empty selections are usage errors', async () => {
  const token = CRAWLERS.find(item => item.purpose === 'training').token;
  const cli = capture();
  assert.equal(await cli.invoke(['https://example.com', '--purpose', 'training', '--crawler', token.toLowerCase(), '--json']), 0);
  assert.equal(JSON.parse(cli.output()).results.length, 1);
  const empty = capture();
  assert.equal(await empty.invoke(['https://example.com', '--purpose', 'user', '--crawler', token]), 2);
  assert.match(empty.error(), /No crawlers match/);
  const purposes = capture();
  await purposes.invoke(['https://example.com', '--purpose', 'search', '--purpose', 'user', '--json']);
  assert.ok(JSON.parse(purposes.output()).results.every(item => ['search', 'user'].includes(item.purpose)));
});

test('Markdown and JSON are complete reports without ANSI escapes', async () => {
  const markdown = capture({ tty: true });
  assert.equal(await markdown.invoke(['https://example.com', '--markdown']), 0);
  assert.match(markdown.output(), /^# AI crawler access:/);
  assert.ok(!markdown.output().includes('\u001b'));
  const json = capture({ tty: true });
  assert.equal(await json.invoke(['https://example.com', '--json']), 0);
  assert.equal(JSON.parse(json.output()).crawlers.length, CRAWLERS.length);
  assert.ok(!json.output().includes('\u001b'));
  assert.equal(json.error(), '');
});

test('TTY colour, --no-colour, NO_COLOR including empty value, and non-TTY defaults', async () => {
  for (const [tty, env, flags, coloured] of [
    [true, {}, [], true], [true, {}, ['--no-colour'], false],
    [true, { NO_COLOR: '1' }, [], false], [true, { NO_COLOR: '' }, [], false],
    [false, {}, [], false]
  ]) {
    const cli = capture({ tty, env });
    assert.equal(await cli.invoke(['https://example.com', '--crawler', 'ExampleBot', ...flags]), 0);
    assert.equal(cli.output().includes('\u001b['), coloured);
  }
});

test('missing local files are runtime errors; network failure remains a report', async () => {
  const missing = capture({ readFile: async () => { throw new Error('example failure'); } });
  assert.equal(await missing.invoke(['--robots-file', 'missing.txt']), 2);
  assert.equal(missing.output(), '');
  assert.equal(missing.error(), 'Error: Could not read robots file.\n');
  for (const [policy, expected] of [['none', 0], ['blocked', 1], ['allowed', 0]]) {
    const cli = capture({ fetchImpl: async () => { throw new Error('example failure'); } });
    assert.equal(await cli.invoke(['https://example.com', '--json', '--fail-on', policy]), expected);
    const result = JSON.parse(cli.output());
    assert.equal(result.source.policy, 'disallow');
    assert.ok(result.results.every(item => !item.allowed));
    assert.equal(cli.error(), '');
  }
});

test('HTTP unavailable statuses produce allowed results and timeout option reaches fetch', async () => {
  const unavailable = capture({ fetchImpl: async () => new Response(null, { status: 404 }) });
  assert.equal(await unavailable.invoke(['https://example.com', '--json', '--fail-on', 'allowed']), 1);
  const result = JSON.parse(unavailable.output());
  assert.ok(result.results.every(item => item.allowed));
  assert.ok(result.warnings.some(item => item.code === 'no-robots'));
  const timeout = capture({ fetchImpl: async (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('example timeout')), { once: true });
  }) });
  assert.equal(await timeout.invoke(['https://example.com', '--timeout', '10', '--json']), 0);
  assert.equal(JSON.parse(timeout.output()).source.policy, 'disallow');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { CRAWLERS, PURPOSES, selectCrawlers } from '../src/crawlers.js';
import { buildReport, formatReport } from '../src/report.js';

const source = { kind: 'file', policy: 'rules', text: '', truncated: false };
const crawlers = [
  { token: 'ExampleBot', operator: 'Example', purpose: 'training', info: 'https://example.com/bot' },
  { token: 'OtherBot', operator: 'Example', purpose: 'training', info: 'https://example.org/bot' }
];
const report = (text, metadata = {}, options = {}) => buildReport(text, { ...source, ...metadata }, { crawlers, ...options });
const codes = result => result.warnings.map(item => item.code);

test('each parser warning has a triggering and a non-triggering case', () => {
  for (const [code, bad, good] of [
    ['empty-group', 'User-agent: ExampleBot', 'User-agent: ExampleBot\nDisallow: /'],
    ['empty-disallow', 'User-agent: ExampleBot\nDisallow:', 'User-agent: ExampleBot\nDisallow: /'],
    ['invalid-agent', 'User-agent: ExampleBot/1.1', 'User-agent: ExampleBot'],
    ['invalid-agent', 'User-agent: https://example.com/bot', 'User-agent: ExampleBot'],
    ['orphan-rule', 'Disallow: /\nUser-agent: ExampleBot', 'User-agent: ExampleBot\nDisallow: /'],
    ['unparsed', 'missing colon', 'X-unknown: ignored']
  ]) {
    assert.ok(codes(report(bad)).includes(code), code);
    assert.ok(!codes(report(good)).includes(code), code);
  }
});

test('control token warning only when it has a non-empty disallow', () => {
  const token = CRAWLERS.find(crawler => crawler.operator === 'Google').token;
  assert.ok(codes(report(`User-agent: ${token}\nDisallow: /`)).includes('google-search'));
  assert.ok(!codes(report(`User-agent: ${token}\nAllow: /`)).includes('google-search'));
  assert.ok(!codes(report(`User-agent: ${token}\nDisallow:`)).includes('google-search'));
  assert.match(report(`User-agent: ${token}\nDisallow: /`).warnings[0].message, /does not remove/);
});

test('missing, unavailable, unreachable and truncated sources warn only when applicable', () => {
  for (const status of [404, 410]) assert.ok(codes(report('', { status, policy: 'allow' })).includes('no-robots'));
  assert.ok(!codes(report('')).includes('no-robots'));
  assert.ok(codes(report('', { status: 403, policy: 'allow', message: 'Unavailable.' })).includes('robots-unavailable'));
  assert.ok(!codes(report('')).includes('robots-unavailable'));
  assert.ok(codes(report('', { policy: 'disallow', message: 'Unreachable.' })).includes('robots-unreachable'));
  assert.ok(!codes(report('')).includes('robots-unreachable'));
  assert.ok(codes(report('', { truncated: true })).includes('truncated'));
  assert.ok(!codes(report('')).includes('truncated'));
  assert.ok(report('User-agent: *\nDisallow: /', { policy: 'allow' }).results.every(result => result.allowed));
  assert.ok(report('', { policy: 'disallow' }, { paths: ['/', '/robots.txt'] }).results.every(result => !result.allowed));
});

test('summaries count crawlers independently for each path and produce all three verdicts', () => {
  const result = report('User-agent: ExampleBot\nDisallow: /\nUser-agent: OtherBot\nDisallow: /secret', {}, { paths: ['/', '/secret', '/robots.txt'] });
  assert.deepEqual(result.summaries.map(item => [item.path, item.blocked, item.total, item.verdict]), [
    ['/', 1, 2, 'mixed'], ['/secret', 2, 2, 'all blocked'], ['/robots.txt', 0, 2, 'all allowed']
  ]);
  assert.equal(result.results[0].rule.line, 2);
  assert.equal(result.results[0].group, 'ExampleBot');
  const text = formatReport(result);
  assert.match(text, /Training crawlers \(\/\): 1 of 2 blocked/);
  assert.match(text, /Verdict \(training, \/secret\): all blocked/);
});

test('text and Markdown include notes, rule lines, delay, sitemaps and warnings', () => {
  const result = report('User-agent: *\nDisallow: /\nCrawl-delay: 2\nSitemap: https://example.net/map.xml\nDisallow:', {}, {
    crawlers: [{ ...crawlers[0], note: 'Control token.' }], paths: ['/', '/a|b<script>']
  });
  const text = formatReport(result);
  for (const content of ['Control token.', 'line 2', 'wildcard *', 'Crawl-delay: 2', 'non-standard', 'Sitemap:', 'Warning']) assert.ok(text.includes(content), content);
  assert.match(formatReport(result, { markdown: true }), /^# AI crawler access:/);
  assert.ok(formatReport(result, { markdown: true }).includes('/a\\|b&lt;script&gt;'));
  assert.ok(!text.includes('\u001b['));
  assert.ok(formatReport(result, { colour: true }).includes('\u001b[31m'));
  const hostile = report('unparseable\u001b[31m');
  assert.ok(!formatReport(hostile).includes('\u001b'));
  assert.ok(formatReport(hostile).includes('\\u001b'));
  assert.equal('text' in result.source, false);
});

test('crawler list has valid metadata, user caveats and explicit control token notes', () => {
  assert.equal(CRAWLERS.length, 20);
  assert.equal(new Set(CRAWLERS.map(item => item.token.toLowerCase())).size, CRAWLERS.length);
  for (const crawler of CRAWLERS) {
    assert.ok(PURPOSES.includes(crawler.purpose));
    assert.ok(crawler.operator);
    assert.equal(new URL(crawler.info).protocol, 'https:');
    if (crawler.purpose === 'user') assert.match(crawler.note, /may not follow robots.txt/);
  }
  const controls = CRAWLERS.filter(item => item.note.includes('Control token'));
  assert.equal(controls.length, 2);
  assert.ok(controls.some(item => item.note.includes('robots.txt is its only signal')));
  assert.equal(CRAWLERS.filter(item => item.operator === 'Google').length, 1);
});

test('repeatable crawler selection is case-insensitive, deduplicated and intersects purpose filters', () => {
  const known = CRAWLERS[0];
  assert.deepEqual(selectCrawlers({ crawlers: [known.token.toLowerCase(), known.token] }), [known]);
  assert.deepEqual(selectCrawlers({ crawlers: [known.token], purposes: ['user'] }), []);
  assert.ok(selectCrawlers({ purposes: ['training', 'search'] }).every(item => ['training', 'search'].includes(item.purpose)));
  const unknown = selectCrawlers({ crawlers: ['ExampleBot'], purposes: ['mixed'] });
  assert.equal(unknown[0].token, 'ExampleBot');
  assert.equal(unknown[0].info, null);
  assert.match(unknown[0].note, /Unknown token/);
  assert.equal(selectCrawlers({}).length, CRAWLERS.length);
});

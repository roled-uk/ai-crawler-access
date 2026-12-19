import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fetchRobots, MAX_BYTES, readRobotsFile, siteUrl } from '../src/fetch.js';

async function localServer(t, handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('fetches only origin /robots.txt with the required User-Agent and no credentials', async t => {
  const requests = [];
  const origin = await localServer(t, (request, response) => {
    requests.push({ path: request.url, agent: request.headers['user-agent'], auth: request.headers.authorization, cookie: request.headers.cookie });
    response.end('User-agent: *\nDisallow: /secret');
  });
  const url = new URL('/ignored?q=value#fragment', origin);
  url.username = 'example';
  url.password = 'example';
  const result = await fetchRobots(url.href);
  assert.equal(result.policy, 'rules');
  assert.equal(result.status, 200);
  assert.match(result.text, /Disallow: \/secret/);
  assert.equal(result.url, `${origin}/robots.txt`);
  assert.deepEqual(requests, [{ path: '/robots.txt', agent: 'ai-crawler-access/1.0.0', auth: undefined, cookie: undefined }]);
});

test('4xx means unavailable and allowed; 5xx means unreachable and blocked', async t => {
  let status = 200;
  const origin = await localServer(t, (request, response) => {
    response.writeHead(status);
    response.end('User-agent: *\nDisallow: /');
  });
  for (status of [400, 401, 403, 404, 410, 429, 499]) {
    const result = await fetchRobots(origin);
    assert.equal(result.policy, 'allow', String(status));
    assert.equal(result.status, status);
    assert.equal(result.text, '');
    assert.match(result.message, /2\.3\.1\.3/);
  }
  for (status of [500, 503, 599]) {
    const result = await fetchRobots(origin);
    assert.equal(result.policy, 'disallow', String(status));
    assert.equal(result.text, '');
    assert.match(result.message, /2\.3\.1\.4/);
  }
  status = 204;
  assert.equal((await fetchRobots(origin)).policy, 'rules');
});

test('follows five redirects including relative Locations, then parses the file', async t => {
  const requests = [];
  const origin = await localServer(t, (request, response) => {
    requests.push(request.url);
    const step = request.url === '/robots.txt' ? 0 : Number(request.url.slice(6));
    if (step < 5) response.writeHead(302, { Location: `/step/${step + 1}` }).end();
    else response.end('User-agent: *\nDisallow: /');
  });
  const result = await fetchRobots(origin);
  assert.equal(requests.length, 6);
  assert.equal(result.policy, 'rules');
  assert.equal(result.url, `${origin}/step/5`);
  assert.match(result.text, /Disallow/);
});

test('sixth redirect is unavailable, allows access and never fetches a seventh URL', async t => {
  let requests = 0;
  const origin = await localServer(t, (request, response) => {
    requests++;
    response.writeHead(301, { Location: '/again' }).end();
  });
  const result = await fetchRobots(origin);
  assert.equal(result.policy, 'allow');
  assert.match(result.message, /redirect limit/);
  assert.equal(requests, 6);
});

test('redirects across origins strip credentials and never forward cookies', async t => {
  let received;
  const destination = await localServer(t, (request, response) => {
    received = request.headers;
    response.end('User-agent: *\nAllow: /');
  });
  const target = new URL('/redirected', destination);
  target.username = 'example';
  target.password = 'example';
  const origin = await localServer(t, (request, response) => {
    response.writeHead(307, { Location: target.href, 'Set-Cookie': 'example=value' }).end();
  });
  const result = await fetchRobots(origin);
  assert.equal(result.policy, 'rules');
  assert.equal(received.authorization, undefined);
  assert.equal(received.cookie, undefined);
  assert.equal(result.url, `${destination}/redirected`);
});

test('missing redirect Location allows access, while non-HTTP redirects are unreachable', async t => {
  let location;
  const origin = await localServer(t, (request, response) => {
    response.writeHead(302, location ? { Location: location } : {}).end();
  });
  assert.equal((await fetchRobots(origin)).policy, 'allow');
  location = 'file:robots.txt';
  const result = await fetchRobots(origin);
  assert.equal(result.policy, 'disallow');
  assert.match(result.message, /invalid redirect/);
});

test('network failure and timeout produce a complete disallow report', async t => {
  const broken = await localServer(t, request => request.socket.destroy());
  assert.equal((await fetchRobots(broken)).policy, 'disallow');
  const hanging = await localServer(t, () => {});
  const result = await fetchRobots(hanging, { timeout: 30 });
  assert.equal(result.policy, 'disallow');
  assert.match(result.message, /timeout/);
  const bodyHanging = await localServer(t, (request, response) => {
    response.writeHead(200);
    response.write('User-agent: *\nAllow: /');
  });
  assert.equal((await fetchRobots(bodyHanging, { timeout: 30 })).policy, 'disallow');
});

test('fetch body is capped at 500 KiB and reports truncation', async t => {
  let body = '#'.repeat(MAX_BYTES + 200);
  const origin = await localServer(t, (request, response) => response.end(body));
  const result = await fetchRobots(origin);
  assert.equal(result.policy, 'rules');
  assert.equal(Buffer.byteLength(result.text), MAX_BYTES);
  assert.equal(result.truncated, true);
  body = '#'.repeat(MAX_BYTES);
  assert.equal((await fetchRobots(origin)).truncated, false);
  body = 'User-agent: *\nAllow: /';
  assert.equal((await fetchRobots(origin)).text, body);
});

test('injected fetch receives manual redirects, omitted credentials and a timeout signal', async () => {
  const calls = [];
  const result = await fetchRobots('https://example.com/path', { fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return new Response('User-agent: *\nAllow: /');
  } });
  assert.equal(result.policy, 'rules');
  assert.equal(calls[0].url, 'https://example.com/robots.txt');
  assert.equal(calls[0].options.redirect, 'manual');
  assert.equal(calls[0].options.credentials, 'omit');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  const failed = await fetchRobots('https://example.com', { fetchImpl: async () => { throw new Error('example failure'); } });
  assert.equal(failed.policy, 'disallow');
  assert.ok(!failed.message.includes('example failure'));
});

test('URL validation rejects unsupported or relative URLs and removes credentials', async () => {
  for (const input of ['example.com', '/relative', 'file:robots.txt', 'ftp://example.com']) {
    assert.throws(() => siteUrl(input));
    await assert.rejects(fetchRobots(input));
  }
  assert.equal(siteUrl('https://example:example@example.com/path#fragment').href, 'https://example.com/path');
});

test('local files are bounded, preserve small files, close handles and report missing files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-crawler-access-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'robots.txt');
  await writeFile(path, '#'.repeat(MAX_BYTES + 1));
  const large = await readRobotsFile(path);
  assert.equal(large.text.length, MAX_BYTES);
  assert.equal(large.truncated, true);
  await writeFile(path, 'User-agent: *\nDisallow: /secret');
  const small = await readRobotsFile(path);
  assert.equal(small.text, 'User-agent: *\nDisallow: /secret');
  assert.equal(small.truncated, false);
  await assert.rejects(readRobotsFile(join(directory, 'missing.txt')));
});

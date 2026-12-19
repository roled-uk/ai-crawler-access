import { open } from 'node:fs/promises';

export const MAX_BYTES = 500 * 1024;

export function siteUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Site URL must be an absolute HTTP or HTTPS URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS URLs are supported.');
  url.username = '';
  url.password = '';
  url.hash = '';
  return url;
}

export async function readRobotsFile(path) {
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes);
      if (!bytesRead) break;
      bytes += bytesRead;
    }
    return { text: buffer.subarray(0, Math.min(bytes, MAX_BYTES)).toString('utf8'), truncated: bytes > MAX_BYTES, policy: 'rules', kind: 'file' };
  } finally { await file.close(); }
}

export async function fetchRobots(input, { timeout = 10000, fetchImpl = globalThis.fetch } = {}) {
  let url = new URL('/robots.txt', siteUrl(input));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const outcome = (policy, message, status = null) => ({ kind: 'http', url: url.href, status, policy, message, text: '', truncated: false });
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await fetchImpl(url.href, {
        redirect: 'manual', credentials: 'omit', signal: controller.signal,
        headers: { 'User-Agent': 'ai-crawler-access/1.0.0' }
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (redirects === 5 || !location) {
          return outcome('allow', 'robots.txt unavailable: redirect limit exceeded or missing Location; all paths allowed (RFC 9309 section 2.3.1.2).', response.status);
        }
        url = siteUrl(new URL(location, url).href);
        continue;
      }
      if (response.status >= 400) {
        await response.body?.cancel();
        return response.status < 500
          ? outcome('allow', 'robots.txt unavailable (4xx); all paths allowed (RFC 9309 section 2.3.1.3).', response.status)
          : outcome('disallow', 'robots.txt unreachable (5xx); all paths blocked (RFC 9309 section 2.3.1.4).', response.status);
      }
      if (!response.ok) throw new Error('Unexpected HTTP status.');
      const chunks = [];
      let size = 0;
      let truncated = false;
      if (response.body) {
        const reader = response.body.getReader();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            const remaining = MAX_BYTES - size;
            chunks.push(value.subarray(0, remaining));
            size += Math.min(value.length, remaining);
            if (value.length > remaining) {
              truncated = true;
              await reader.cancel();
              break;
            }
          }
        } finally { reader.releaseLock(); }
      }
      return { ...outcome('rules', 'robots.txt fetched.', response.status), text: Buffer.concat(chunks).toString('utf8'), truncated };
    }
  } catch {
    return outcome('disallow', 'robots.txt unreachable (network failure, invalid redirect or timeout); all paths blocked (RFC 9309 section 2.3.1.4).');
  } finally { clearTimeout(timer); }
}

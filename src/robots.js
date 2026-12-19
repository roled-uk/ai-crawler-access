export const PRODUCT_TOKEN = /^[a-z_-]+$/i;

export function parseRobots(text) {
  const result = { groups: [], sitemaps: [], warnings: [], unparsed: [] };
  let group;
  const warn = (code, line, message) => result.warnings.push({ code, line, message });
  const invalid = (line, text) => result.unparsed.push({ line, text });
  text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).forEach((raw, index) => {
    const line = index + 1;
    const content = raw.split('#', 1)[0].trim();
    if (!content) return;
    const record = /^([^:\s]+)[ \t]*:[ \t]*(.*)$/.exec(content);
    if (!record) return invalid(line, content);
    const [, name, value] = record;
    const key = name.toLowerCase();
    if (key === 'user-agent') {
      if (!group || group.started) {
        group = { agents: [], rules: [], crawlDelays: [], line, started: false };
        result.groups.push(group);
      }
      if (value !== '*' && !PRODUCT_TOKEN.test(value)) {
        warn('invalid-agent', line, 'User-agent must be a product token without a version, URL or spaces.');
        invalid(line, content);
      } else {
        group.agents.push(value);
      }
    } else if (key === 'sitemap') {
      if (value) result.sitemaps.push({ url: value, line });
      else invalid(line, content);
    } else if (['allow', 'disallow', 'crawl-delay'].includes(key)) {
      if (!group) {
        warn('orphan-rule', line, 'Rule before any user-agent is ignored.');
        return;
      }
      if (key !== 'crawl-delay') group.started = true;
      if (key === 'crawl-delay') {
        if (/^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value))) {
          group.crawlDelays.push({ value: Number(value), line });
        } else invalid(line, content);
      } else if (value && (!/^[/*]/.test(value) || /[\s\u0000-\u001f\u007f\ufffd]/u.test(value))) {
        invalid(line, content);
      } else {
        group.rules.push({ type: key, pattern: value, line });
        if (key === 'disallow' && !value) {
          warn('empty-disallow', line, 'Empty Disallow blocks nothing; use \'/\' to block everything.');
        }
      }
    }
  });
  return result;
}

// Decode only unreserved octets. Encoded separators remain distinct from raw ones.
export function normalise(value) {
  return value.replace(/%[\da-f]{2}|[^\x21-\x7e]|[%*$]/giu, part => {
    if (/^%[\da-f]{2}$/i.test(part)) {
      const char = String.fromCharCode(parseInt(part.slice(1), 16));
      return /[a-z\d._~-]/i.test(char) ? char : part.toUpperCase();
    }
    return encodeURIComponent(part).replace(/[\*$]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  });
}

// Ordered literal searches avoid compiling untrusted wildcard patterns as regexes.
function matches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*').map(normalise);
  let position = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    let found;
    if (index === 0) found = path.startsWith(part) ? 0 : -1;
    else if (anchored && index === parts.length - 1) {
      found = path.endsWith(part) ? path.length - part.length : -1;
    } else found = path.indexOf(part, position);
    if (found < position) return false;
    position = found + part.length;
  }
  return !anchored || position === path.length;
}

export function matchRobots(robots, token, path) {
  const specific = robots.groups.filter(group => group.agents.some(agent => agent.toLowerCase() === token.toLowerCase()));
  const groups = specific.length ? specific : robots.groups.filter(group => group.agents.includes('*'));
  const result = {
    allowed: true,
    group: groups.length ? (specific.length ? token : '*') : null,
    groupType: groups.length ? (specific.length ? 'specific' : 'wildcard') : 'none',
    groupLines: groups.map(group => group.line),
    rule: null,
    crawlDelays: groups.flatMap(group => group.crawlDelays)
  };
  const target = normalise(path.split('#', 1)[0]);
  if (target === '/robots.txt') return { ...result, reason: '/robots.txt is implicitly allowed by RFC 9309.' };
  let longest = -1;
  for (const rule of groups.flatMap(group => group.rules)) {
    if (!rule.pattern || !matches(rule.pattern, target)) continue;
    const length = rule.pattern.replace(/\$$/, '').split('*').map(normalise).join('').length;
    if (length > longest || (length === longest && rule.type === 'allow' && result.rule?.type !== 'allow')) {
      longest = length;
      result.rule = rule;
      result.allowed = rule.type === 'allow';
    }
  }
  return { ...result, reason: result.rule ? 'Matching rule.' : 'No matching rule; access is allowed.' };
}

import { CRAWLERS, PURPOSES } from './crawlers.js';
import { matchRobots, parseRobots } from './robots.js';

export function buildReport(text, source, { site = null, paths = ['/'], crawlers = CRAWLERS } = {}) {
  const robots = parseRobots(text);
  const warnings = [...robots.warnings];
  const warn = (code, line, message) => warnings.push({ code, line, message });
  for (const group of robots.groups) {
    const tokens = group.agents.filter(agent => [...CRAWLERS, ...crawlers].some(crawler => crawler.token.toLowerCase() === agent.toLowerCase()));
    if (tokens.length && !group.rules.length) {
      warn('empty-group', group.line, `${tokens.join(', ')} group has no rules and allows everything unless another matching group supplies rules.`);
    }
    if (group.agents.some(agent => agent.toLowerCase() === 'google-extended') && group.rules.some(rule => rule.type === 'disallow' && rule.pattern)) {
      warn('google-search', group.line, 'Blocking Google-Extended does not remove a site from Google Search or affect its ranking.');
    }
  }
  if (source.policy === 'allow') {
    warn(source.status === 404 || source.status === 410 ? 'no-robots' : 'robots-unavailable', null,
      source.status === 404 || source.status === 410 ? 'No robots.txt found; all paths are allowed.' : source.message);
  }
  if (source.policy === 'disallow') warn('robots-unreachable', null, source.message);
  if (source.truncated) warn('truncated', null, 'Only the first 500 KiB of robots.txt were parsed; later rules may change these results.');
  for (const item of robots.unparsed) warn('unparsed', item.line, `Could not parse: ${item.text}`);
  const results = crawlers.flatMap(crawler => paths.map(path => {
    const match = source.policy === 'rules' ? matchRobots(robots, crawler.token, path) : {
      allowed: source.policy === 'allow', group: null, groupType: 'none', groupLines: [], rule: null, crawlDelays: [], reason: source.message
    };
    return { token: crawler.token, purpose: crawler.purpose, path, ...match };
  }));
  const summaries = PURPOSES.flatMap(purpose => paths.flatMap(path => {
    const items = results.filter(result => result.purpose === purpose && result.path === path);
    if (!items.length) return [];
    const blocked = items.filter(result => !result.allowed).length;
    return [{ purpose, path, blocked, total: items.length, verdict: blocked === 0 ? 'all allowed' : blocked === items.length ? 'all blocked' : 'mixed' }];
  }));
  const { text: ignored, ...metadata } = source;
  return { site, source: metadata, paths, crawlers, results, summaries, warnings, sitemaps: robots.sitemaps, unparsed: robots.unparsed };
}

export function clean(value) {
  return String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function formatReport(report, { markdown = false, colour = false } = {}) {
  const escape = value => markdown ? clean(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\|`*_[\]]/g, '\\$&') : clean(value);
  const status = allowed => colour ? `\u001b[${allowed ? 32 : 31}m${allowed ? 'allowed' : 'blocked'}\u001b[0m` : allowed ? 'allowed' : 'blocked';
  const lines = [`${markdown ? '# ' : ''}AI crawler access: ${escape(report.site || 'local robots.txt')}`, '', escape(report.source.message || 'Local robots.txt policy.'), ''];
  const labels = { training: 'Training crawlers', search: 'Search crawlers', user: 'User-requested fetchers', mixed: 'Mixed-purpose crawlers' };
  for (const summary of report.summaries) {
    lines.push(`${labels[summary.purpose]} (${escape(summary.path)}): ${summary.blocked} of ${summary.total} blocked`);
    lines.push(`Verdict (${summary.purpose}, ${escape(summary.path)}): ${summary.verdict}`);
  }
  lines.push('');
  for (const warning of report.warnings) lines.push(`Warning${warning.line ? ` (line ${warning.line})` : ''}: ${escape(warning.message)}`);
  if (report.warnings.length) lines.push('');
  for (const crawler of report.crawlers) {
    lines.push(`${markdown ? '## ' : ''}${escape(crawler.token)} (${escape(crawler.operator)}; ${crawler.purpose})`);
    if (crawler.info) lines.push(`Info: ${escape(crawler.info)}`);
    if (crawler.note) lines.push(escape(crawler.note));
    for (const result of report.results.filter(item => item.token === crawler.token)) {
      const group = result.group ? `${result.groupType} ${result.group} (group lines ${result.groupLines.join(', ')})` : 'none';
      const rule = result.rule ? `${result.rule.type}: ${result.rule.pattern} (line ${result.rule.line})` : result.reason;
      lines.push(`- ${escape(result.path)}: ${status(result.allowed)}; group: ${escape(group)}; ${escape(rule)}`);
      for (const delay of result.crawlDelays) lines.push(`  Crawl-delay: ${delay.value} seconds (non-standard; line ${delay.line}).`);
    }
    lines.push('');
  }
  for (const sitemap of report.sitemaps) lines.push(`Sitemap: ${escape(sitemap.url)} (line ${sitemap.line})`);
  return lines.join('\n') + '\n';
}

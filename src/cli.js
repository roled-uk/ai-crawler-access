import { PURPOSES, selectCrawlers } from './crawlers.js';
import { fetchRobots, readRobotsFile, siteUrl } from './fetch.js';
import { buildReport, clean, formatReport } from './report.js';
import { PRODUCT_TOKEN } from './robots.js';

export const HELP = `Usage: ai-crawler-access <site-url> [options]
       ai-crawler-access --robots-file PATH [site-url] [options]

Report RFC 9309 policy for AI crawlers. Control tokens describe data use.
Checks / by default, plus each additional --path. Reports do not prove compliance.

Options:
  --robots-file PATH       Read a local robots.txt instead of fetching
  --path PATH              Additional path, including query if needed (repeatable)
  --purpose PURPOSE        training, search, user or mixed (repeatable)
  --crawler TOKEN          Check only these tokens; unknown tokens accepted (repeatable)
  --fail-on POLICY         blocked, allowed or none (default: none)
  --json                   One JSON document on stdout
  --markdown               Markdown report
  --timeout MS             Whole fetch timeout in milliseconds (default: 10000)
  --no-colour              Disable colour (also honours NO_COLOR)
  --help, -h               Show this help

Exit codes: 0 report/policy passes; 1 any selected result matches --fail-on;
2 usage or local runtime error. HTTP/network failures are reported as policy.
Summaries and verdicts are per purpose and path. Unknown tokens use mixed.

Examples:
  ai-crawler-access https://example.com --path /articles --purpose training
  ai-crawler-access --robots-file robots.txt --json --fail-on allowed
`;

export function parseOptions(args) {
  const options = { paths: ['/'], purposes: [], crawlers: [], failOn: 'none', timeout: 10000 };
  const values = { '--robots-file': 'robotsFile', '--path': 'paths', '--purpose': 'purposes', '--crawler': 'crawlers', '--fail-on': 'failOn', '--timeout': 'timeout' };
  const flags = { '--json': 'json', '--markdown': 'markdown', '--no-colour': 'noColour', '--help': 'help', '-h': 'help' };
  let positional = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--' && !positional) { positional = true; continue; }
    if (arg.startsWith('-') && !positional) {
      const separator = arg.indexOf('=');
      const key = separator < 0 ? arg : arg.slice(0, separator);
      if (flags[key] && separator < 0) options[flags[key]] = true;
      else if (values[key]) {
        const value = separator < 0 ? args[++index] : arg.slice(separator + 1);
        if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}.`);
        const field = values[key];
        if (Array.isArray(options[field])) options[field].push(value);
        else options[field] = value;
      } else throw new Error(`Unknown option: ${key}.`);
    } else {
      if (options.site !== undefined) throw new Error('Only one site URL may be supplied.');
      options.site = siteUrl(arg).origin;
    }
  }
  if (!options.help && !options.site && !options.robotsFile) throw new Error('Supply a site URL or --robots-file PATH.');
  if (options.json && options.markdown) throw new Error('--json and --markdown cannot be combined.');
  if (options.purposes.some(purpose => !PURPOSES.includes(purpose))) throw new Error('Purpose must be training, search, user or mixed.');
  if (options.crawlers.some(token => !PRODUCT_TOKEN.test(token))) throw new Error('Crawler must be a product token using letters, underscores and hyphens.');
  if (options.paths.some(path => !path.startsWith('/') || /[\s#\u0000-\u001f\u007f]/u.test(path))) throw new Error('Paths must start with / and contain no spaces, control characters or fragments.');
  if (!['blocked', 'allowed', 'none'].includes(options.failOn)) throw new Error('--fail-on must be blocked, allowed or none.');
  if (!/^\d+$/.test(String(options.timeout)) || Number(options.timeout) < 1 || Number(options.timeout) > 2147483647) throw new Error('--timeout must be an integer from 1 to 2147483647 milliseconds.');
  options.timeout = Number(options.timeout);
  options.paths = [...new Set(options.paths)];
  return options;
}

export async function run(args, { stdout = process.stdout, stderr = process.stderr, env = process.env, fetchImpl = globalThis.fetch, readFile = readRobotsFile } = {}) {
  try {
    const options = parseOptions(args);
    if (options.help) { stdout.write(HELP); return 0; }
    const crawlers = selectCrawlers(options);
    if (!crawlers.length) throw new Error('No crawlers match the selected filters.');
    let source;
    if (options.robotsFile) {
      try { source = await readFile(options.robotsFile); } catch { throw new Error('Could not read robots file.'); }
    } else source = await fetchRobots(options.site, { timeout: options.timeout, fetchImpl });
    const report = buildReport(source.text, source, { ...options, crawlers });
    const colour = Boolean(stdout.isTTY) && !options.noColour && env.NO_COLOR === undefined && !options.markdown;
    stdout.write(options.json ? JSON.stringify(report, null, 2) + '\n' : formatReport(report, { markdown: options.markdown, colour }));
    return report.results.some(result => options.failOn === (result.allowed ? 'allowed' : 'blocked')) ? 1 : 0;
  } catch (error) {
    stderr.write(`Error: ${clean(error.message)}\n`);
    return 2;
  }
}

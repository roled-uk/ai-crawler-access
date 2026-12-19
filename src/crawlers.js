const openai = 'https://developers.openai.com/api/docs/bots';
const anthropic = 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler';
const perplexity = 'https://docs.perplexity.ai/docs/resources/perplexity-crawlers';
const meta = 'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/';
const userNote = 'User-requested fetcher: some operators say these may not follow robots.txt. This result reports the policy only.';

export const PURPOSES = ['training', 'search', 'user', 'mixed'];
export const CRAWLERS = [
  ['GPTBot', 'OpenAI', 'training', openai],
  ['OAI-SearchBot', 'OpenAI', 'search', openai],
  ['ChatGPT-User', 'OpenAI', 'user', openai],
  ['ClaudeBot', 'Anthropic', 'training', anthropic],
  ['Claude-SearchBot', 'Anthropic', 'search', anthropic],
  ['Claude-User', 'Anthropic', 'user', anthropic],
  ['Google-Extended', 'Google', 'mixed', 'https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers#google-extended', 'Control token, not a crawler: robots.txt is its only signal. Controls training and grounding; does not affect Google Search inclusion or ranking.'],
  ['Applebot-Extended', 'Apple', 'training', 'https://support.apple.com/119829', 'Control token, not a crawler: controls use of Applebot data for foundation model training.'],
  ['PerplexityBot', 'Perplexity', 'search', perplexity],
  ['Perplexity-User', 'Perplexity', 'user', perplexity],
  ['CCBot', 'Common Crawl', 'mixed', 'https://commoncrawl.org/ccbot', 'Open crawl data has multiple uses, including AI training.'],
  ['Bytespider', 'ByteDance', 'training', 'https://zhanzhang.toutiao.com/docs/intro/26899', 'Training classification includes reported AI use; operator crawler documentation also describes search.'],
  ['Meta-ExternalAgent', 'Meta', 'mixed', meta],
  ['Meta-ExternalFetcher', 'Meta', 'user', meta],
  ['Amazonbot', 'Amazon', 'mixed', 'https://developer.amazon.com/docs/amazonbot/amazonbot'],
  ['cohere-ai', 'Cohere', 'training', 'https://docs.cohere.com/v2/docs/cohere-web-crawlers', 'Legacy/reported token: current operator documentation lists no active training crawler and does not confirm this token.'],
  ['Diffbot', 'Diffbot', 'search', 'https://www.diffbot.com/docs/crawl/faq/robots-txt'],
  ['DuckAssistBot', 'DuckDuckGo', 'search', 'https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot'],
  ['MistralAI-User', 'Mistral AI', 'user', 'https://docs.mistral.ai/robots'],
  ['YouBot', 'You.com', 'search', 'https://you.com/docs/youbot']
].map(([token, operator, purpose, info, note = '']) => ({
  token, operator, purpose, info,
  note: purpose === 'user' ? userNote : note
}));

export function selectCrawlers({ crawlers = [], purposes = [] }) {
  const selected = crawlers.length ? [...new Set(crawlers.map(token => token.toLowerCase()))].map(token => {
    return CRAWLERS.find(crawler => crawler.token.toLowerCase() === token) || {
      token: crawlers.find(value => value.toLowerCase() === token), operator: 'Unknown', purpose: 'mixed', info: null,
      note: 'Unknown token; purpose provisionally grouped as mixed.'
    };
  }) : CRAWLERS;
  return selected.filter(crawler => !purposes.length || purposes.includes(crawler.purpose));
}

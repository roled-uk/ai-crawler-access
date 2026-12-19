# ai-crawler-access

[![CI](https://github.com/roled-uk/ai-crawler-access/actions/workflows/ci.yml/badge.svg)](https://github.com/roled-uk/ai-crawler-access/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

ai-crawler-access reports what a site's robots.txt policy says about AI crawler access. It is for site owners and developers who want to review that policy for selected crawler tokens and paths.

- Fetches robots.txt from a site's origin or reads a local file.
- Checks `/` and any additional paths against a built-in list or selected tokens.
- Summarises results by purpose and path, with the matching group and rule.
- Reports warnings, sitemap entries and recognised crawl delays.
- Produces text, JSON or Markdown reports and can fail on selected results.

## Usage

Node.js 20 or newer is required. Run without installing:

```sh
npx github:roled-uk/ai-crawler-access#v1.0.0 <args>
```

Alternatively, clone the repository and run `node bin/ai-crawler-access.js` with the same arguments. For example:

```sh
node bin/ai-crawler-access.js https://example.com
node bin/ai-crawler-access.js https://example.com --path /articles --purpose training
node bin/ai-crawler-access.js https://example.com --crawler ExampleBot --json
node bin/ai-crawler-access.js --robots-file robots.txt --markdown --fail-on blocked
```

The site argument must be an absolute HTTP or HTTPS URL. Its origin is used to fetch `/robots.txt`; a path in the URL is not checked unless supplied with `--path`. When reading a local file, the optional site URL is used for display only. Additional paths must begin with `/` and may include a query, but not spaces or fragments.

For a site whose robots.txt blocks GPTBot and other training crawlers in their own groups and allows everything else, an excerpt of the text report looks like this:

```text
AI crawler access: https://example.com

robots.txt fetched.

Training crawlers (/): 5 of 5 blocked
Verdict (training, /): all blocked
Search crawlers (/): 0 of 6 blocked
Verdict (search, /): all allowed

GPTBot (OpenAI; training)
Info: https://developers.openai.com/api/docs/bots
- /: blocked; group: specific GPTBot (group lines 4); disallow: / (line 5)

OAI-SearchBot (OpenAI; search)
Info: https://developers.openai.com/api/docs/bots
- /: allowed; group: wildcard * (group lines 1); No matching rule; access is allowed.
```

## Options

| Option | Description | Default |
| --- | --- | --- |
| `--robots-file PATH` | Read a local robots.txt instead of fetching it. | Fetch from the site origin. |
| `--path PATH` | Add a path to check; repeatable. | `/` is always checked. |
| `--purpose PURPOSE` | Select `training`, `search`, `user` or `mixed`; repeatable. | All purposes. |
| `--crawler TOKEN` | Select a crawler token; repeatable. Unknown tokens are accepted. | All built-in tokens. |
| `--fail-on POLICY` | Exit with code 1 if any selected result is `blocked` or `allowed`; use `none` to disable. | `none` |
| `--json` | Write one JSON document. | Text report. |
| `--markdown` | Write a Markdown report; cannot be combined with `--json`. | Text report. |
| `--timeout MS` | Set the whole fetch timeout in milliseconds. | `10000` |
| `--no-colour` | Disable colour; `NO_COLOR` also disables it. | Colour for text output on a terminal. |
| `--help`, `-h` | Show help. | Run the report. |

Crawler and purpose filters combine. Unknown tokens are grouped as `mixed`, and selecting filters with no matching crawlers is an error. The timeout must be a whole number from 1 to 2147483647 milliseconds.

## Results and exit codes

Each crawler and path is reported as `allowed` or `blocked`. Each purpose and path has a verdict of `all allowed`, `all blocked` or `mixed`. Warnings describe issues such as unparsed lines or a truncated file; check them alongside the results.

- `0`: the report completed and no result matched `--fail-on`.
- `1`: at least one selected result matched `--fail-on`.
- `2`: a usage or local runtime error occurred, such as an invalid option or unreadable local file.

HTTP and network failures are reported as policy, not as exit code 2. A 4xx response is treated as unavailable and allows all paths; a 5xx response, network failure or timeout is treated as unreachable and blocks all paths. Redirect limits or missing redirect locations are treated as unavailable. The `--fail-on` setting still applies to these results.

## Limitations

- robots.txt is a request, not access control. Some crawlers, especially user-requested fetchers, may not follow it.
- The crawler list is a snapshot; operators add or rename tokens. Control tokens can describe data use rather than a crawler.
- It does not check firewall or CDN bot blocking, meta tags, X-Robots-Tag headers or llms.txt.
- It reports the policy, not whether a crawler has visited or complied with it.
- Only the first 500 KiB of a robots.txt file are parsed; later rules may change the result.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## Licence

MIT, copyright 2026 Roled. See [LICENSE](LICENSE).

# Contributing

Thanks for helping improve ai-crawler-access. Clone the repository and use Node.js 20 or newer. There are no dependencies to install.

From the repository root, run the CLI with a site URL or a local robots.txt file:

```sh
node bin/ai-crawler-access.js https://example.com
node bin/ai-crawler-access.js --robots-file robots.txt
```

Run the tests with:

```sh
npm test
```

The tests use local servers and mocks and never contact the real internet. CI runs the test suite and checks CLI help on Node.js 20, 22 and 24.

Keep changes focused and send small pull requests. Add tests for changed behaviour where applicable, update documentation when needed, and describe what changed, why, and how you tested it. The test suite uses the built-in Node.js test runner.

Follow the existing style: ES modules, two-space indentation, single quotes, semicolons and UK spelling. Use example.com in examples, and remove credentials, personal data and private site details from examples, reports and output. Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

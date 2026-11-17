# Security

Laradebug runs PHP in your projects, talks to their databases and stores API keys, so security reports matter.

## Reporting

Do not open a public issue. Use **[Report a vulnerability](https://github.com/Laradebugger/laradebug/security/advisories/new)** on this repository instead. Only the maintainers see it.

Include what you did, what happened, and the Laradebug and macOS versions. You will get an answer within a week.

## Supported versions

Only the latest release gets fixes. The app updates itself, so please check you are on it before reporting.

## In scope

- A web page, AI answer, dump, log line or file that runs code or reads files it should not.
- A path from the window that reaches a file outside your projects.
- An API key that ends up on disk unencrypted or in a log.
- The assistant writing to a database or a file without your click.

Not in scope: code you run yourself. Laradebug runs whatever PHP you give it, with your project's permissions.

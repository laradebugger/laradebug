![Laradebug: Artisan Tinker on steroids. SQL queries, live logs, a database explorer and an AI agent that can run code for you.](.github/assets/banner.png)

# Laradebug

SQL queries, live logs, a database explorer and an AI agent that can run code for you — no switching required.

Laradebug is Laravel Tinker as a macOS desktop app: write PHP, run it against your project, and see the output, SQL queries, outgoing HTTP requests and logs side by side, with a file editor in the same window.

**[Download](https://github.com/laradebugger/laradebug/releases/latest)** · [Docs](https://laradebug.com/docs/) · [laradebug.com](https://laradebug.com)

## Requirements

- macOS 13 or later, Apple silicon or Intel.
- A Laravel project with `laravel/tinker` installed (`composer install` already run).
- PHP on your Mac (Herd, Homebrew, MAMP…), unless you only run code in Sail, Docker or over SSH.

## What it does

- **Runs code for real.** Each run is a fresh `php artisan tinker` in your project. Queries change real data.
- **Shows what a run did.** Every statement's result, the SQL it ran with bindings and timing, the HTTP requests it made, and what it logged.
- **Database explorer.** Browse, filter and edit tables through your project's own Laravel connection.
- **AI agent.** Claude Code, Anthropic, OpenAI, Google or Ollama. It reads your project and can run code, query the database or propose a migration. Nothing runs or changes until you click.
- **Anywhere your app runs.** Local PHP, Sail, Docker Compose, a Docker container, or a server over SSH.
- **Production is marked red.** The assistant cannot write to a production database unless you allow it.

## What leaves your Mac

- Your messages to the assistant, and the context you attach, go to the AI provider you picked.
- The update check reads this repository's public releases on GitHub.
- Nothing else. There is no telemetry.

API keys are stored encrypted on your Mac, never in the settings file.

## Build from source

```bash
git clone https://github.com/laradebugger/laradebug.git
cd laradebug
npm ci
npm run dev
```

`npm run dev` uses the same settings and projects as an installed Laradebug. To keep them apart, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately, as described in [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

Laradebug includes:

- File icons from [Atom Material Icons](https://github.com/AtomMaterialUI/a-file-icon-idea) by Elior Boukhobza (MIT; the notice is in each SVG).
- The [Geist](https://vercel.com/font) fonts by Vercel (SIL Open Font License; `src/renderer/src/assets/fonts/OFL.txt`).
- [Lucide](https://lucide.dev) icons (ISC) and the [Monaco](https://github.com/microsoft/monaco-editor) editor (MIT).

The [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) it depends on is covered by Anthropic's own terms, not by this licence.

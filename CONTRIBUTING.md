# Contributing

Bug reports, fixes and small improvements are welcome. For anything bigger, open an issue first so we can agree on it before you spend time.

## Setup

You need macOS, Node 22 or later, and a Laravel project to test against.

```bash
npm ci
npm run dev
```

**`npm run dev` shares the installed app's settings, projects and keys.** Run a separate profile instead, so a test never touches your real setup:

```bash
npx electron-vite dev -- --user-data-dir=/tmp/laradebug-dev
```

Quit the installed Laradebug first if you want to test the dumps panel: both use the same ports.

## Checks

Pull requests run these on macOS; run them before you push:

```bash
npm run format:check   # npm run format fixes it
npm run typecheck
npm test
npm run build
```

`npm test` skips the tests that need real PHP. To run them, point it at a Laravel project:

```bash
LARADEBUG_TEST_LARAVEL=/path/to/a/laravel/project npm run test:main
```

## Packaging

`npm run build:mac` signs and notarizes, which needs the maintainers' Apple account. For a local, unsigned app:

```bash
npm run build
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir
```

The app ends up in `dist/mac-arm64/` (or `dist/mac/` on Intel).

## How the code is laid out

- `src/main/`: the main process. Everything with access to files, PHP, git and the network lives here. `index.ts` holds every IPC handler.
- `src/preload/`: the bridge. The window is sandboxed and only reaches main through `window.electronAPI`.
- `src/renderer/`: the Vue app.
- `src/shared/`: types and checks used by both sides.

A few rules the tests enforce:

- Every path that comes from the window is checked in main before it is used.
- The window stays sandboxed, and the preload imports nothing but `electron`.
- Values never go into generated PHP source; they are passed as base64 JSON.
- Colours come from the theme tokens, never a fixed colour, and every `<button>` has one role class.

## Commits

[Conventional Commits](https://www.conventionalcommits.org): `feat(database): …`, `fix: …`. Release notes are built from them.

By contributing you agree that your work is released under the MIT licence.

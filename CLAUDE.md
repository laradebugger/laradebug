# Laradebug - Laravel Tinker Desktop App

## Project Overview
A desktop application for Laravel developers to run Tinker commands with enhanced features like SQL query logging, Ray debugging integration, and code autocompletion.

## Tech Stack
- **Frontend**: Vue 3 + TypeScript + Vite
- **Desktop**: Electron with electron-vite
- **Styling**: TailwindCSS
- **State**: Pinia stores
- **Icons**: lucide-vue-next

## Project Structure
```
src/
├── main/           # Electron main process
│   ├── index.ts    # App entry, IPC handlers
│   ├── menu.ts     # Application menu
│   └── services/   # Backend services
│       ├── TinkerService.ts      # PHP artisan tinker execution
│       ├── RayService.ts         # Ray debug server (port 23517)
│       ├── AutocompleteService.ts
│       ├── ProjectService.ts
│       └── SnippetsService.ts
├── preload/        # Electron preload (IPC bridge)
│   └── index.ts    # ElectronAPI interface
└── renderer/       # Vue frontend
    └── src/
        ├── components/
        │   ├── Editor/           # Code editor, output, SQL, Ray panels
        │   ├── Tabs/             # Tab management
        │   ├── Projects/         # Project sidebar
        │   └── Snippets/         # Code snippets
        ├── stores/               # Pinia stores
        │   ├── projectStore.ts
        │   ├── tabStore.ts
        │   └── rayStore.ts
        └── composables/          # Vue composables
```

## Key Features
- Multi-tab Tinker sessions per project
- SQL query logging with dedicated panel
- Ray/Laradump integration (HTTP server on port 23517)
- PHP class/method autocompletion
- Code snippets library
- Environment badge (local/production indicator)

## Development Commands
```bash
npm run dev          # Start development with hot reload
npm run build        # Build for production
npm run build:mac    # Build macOS DMG
```

## IPC Communication Pattern
1. Define handler in `src/main/index.ts`: `ipcMain.handle('channel:action', ...)`
2. Expose in `src/preload/index.ts`: Add to ElectronAPI interface and implementation
3. Call from renderer: `window.electronAPI.methodName()`

## Testing Laravel Project
The test Laravel project is at: `/Users/roberttenwolde/Sites/debugger/laravel`

## Allowed Commands
Claude can run these without asking:
- `npm run dev` - Start/restart the Electron app
- `pkill -f "laravel-tinker-app"` - Kill the app before restart
- Any file read/write operations in this project

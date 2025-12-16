# Laradebug

A powerful desktop application for Laravel developers to run Tinker commands with enhanced debugging capabilities.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform](https://img.shields.io/badge/platform-macOS-lightgrey.svg)

## Features

### Code Execution
- **Interactive Tinker Sessions** - Run PHP code against your Laravel application with persistent sessions
- **Monaco Editor** - Full-featured code editor with PHP syntax highlighting
- **Code Snippets** - Save and organize frequently used code snippets with tags
- **Execution History** - Access previously executed code

### Debugging Tools
- **SQL Query Logging** - Capture and inspect all database queries with execution time and bindings
- **HTTP Request Monitoring** - Track outgoing HTTP requests with headers, body, and response data
- **Ray/Laradump Integration** - Full support for Ray-style debugging (`ray()`, `dump()`, etc.)
- **Application Logs** - Real-time log viewer powered by Laravel Pail

### Developer Experience
- **Multi-Project Support** - Easily switch between Laravel projects
- **Environment Detection** - Visual indicator for local/staging/production environments
- **PHP Autocompletion** - Intelligent code completion for classes and methods
- **File Editor** - Edit project files directly within the app
- **Keyboard Shortcuts** - Efficient workflow with customizable shortcuts
- **Theming** - Light and dark mode support

## Tech Stack

- **Frontend**: Vue 3 + TypeScript
- **Desktop**: Electron
- **Build Tool**: electron-vite
- **Styling**: Tailwind CSS v4
- **State Management**: Pinia
- **Editor**: Monaco Editor
- **Database**: SQLite (via better-sqlite3)
- **Icons**: Lucide

## Installation

### Prerequisites
- Node.js 18+
- npm or yarn

### Development Setup

```bash
# Clone the repository
git clone https://github.com/yourusername/laradebug.git
cd laradebug

# Install dependencies
npm install

# Start development server
npm run dev
```

### Building for Production

```bash
# Build the application
npm run build

# Build macOS DMG
npm run build:mac
```

## Usage

1. **Add a Project** - Click the + button in the sidebar to add a Laravel project
2. **Write Code** - Use the Monaco editor to write PHP code
3. **Execute** - Press `Cmd+Enter` to run your code
4. **Debug** - View SQL queries, HTTP requests, and debug output in the panels below

### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd+Enter` | Run code |
| `Cmd+K` | Clear output |
| `Cmd+S` | Save snippet |
| `Cmd+P` | Keyboard shortcuts |
| `Cmd+O` | Open project |
| `Cmd+,` | Settings |

## Scripts

```bash
npm run dev          # Start development server
npm run build        # Build for production
npm run build:mac    # Build macOS DMG
npm run typecheck    # Run TypeScript type checking
npm run test         # Run tests
npm run format       # Format code with Prettier
```

## Project Structure

```
src/
├── main/           # Electron main process
│   ├── index.ts    # App entry, IPC handlers
│   ├── menu.ts     # Application menu
│   └── services/   # Backend services
├── preload/        # Electron preload scripts
└── renderer/       # Vue frontend
    └── src/
        ├── components/   # Vue components
        ├── stores/       # Pinia stores
        └── composables/  # Vue composables
```

## Credits

- **[Atom Material Icons](https://github.com/AtomMaterialUI/)** - Application icon
- **[Lucide](https://lucide.dev)** - Beautiful open-source UI icons
- **[Geist](https://vercel.com/font)** by Vercel - Clean, modern font family

## Inspirations & Alternatives

This project was inspired by these amazing tools. If you need more advanced features, consider checking them out:

- **[Tinkerwell](https://tinkerwell.app)** by Beyond Code - If you need SSH connections, Docker support, multiple tabs, or advanced server-side features, Tinkerwell is the industry standard
- **[Ray](https://myray.app)** by Spatie - For more powerful debugging, better dump formatting, and features like queries, models, and application insights, Ray is unmatched
- **[Laradumps](https://github.com/laradumps/laradumps)** - A fantastic open-source debugging tool with a desktop app, great for teams looking for a free Ray alternative with similar capabilities

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

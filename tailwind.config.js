/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./src/renderer/index.html",
    "./src/renderer/src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'bg-primary': '#1a1a2e',
        'bg-secondary': '#16213e',
        'bg-tertiary': '#0f0f1a',
        'accent': '#6366f1',
        'accent-hover': '#4f46e5',
        'border': '#2d2d44',
        'text-primary': '#e4e4e7',
        'text-secondary': '#a1a1aa',
        'text-muted': '#71717a',
        'success': '#22c55e',
        'error': '#ef4444',
        'warning': '#f59e0b',
      },
      fontFamily: {
        mono: ["'SF Mono'", "'Fira Code'", "'JetBrains Mono'", 'Menlo', 'Monaco', 'monospace'],
      },
    },
  },
  plugins: [],
}

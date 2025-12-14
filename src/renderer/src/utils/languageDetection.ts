/**
 * Utility for detecting Monaco Editor language based on file path/extension
 */

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  // PHP
  '.php': 'php',

  // JavaScript/TypeScript
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescript',

  // Web
  '.html': 'html',
  '.htm': 'html',
  '.vue': 'html', // Vue files get HTML highlighting (good enough for basic)
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'scss',
  '.less': 'less',

  // Data formats
  '.json': 'json',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'ini',

  // Documentation
  '.md': 'markdown',
  '.markdown': 'markdown',

  // Database
  '.sql': 'sql',

  // Shell
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',

  // Config
  '.ini': 'ini',
  '.conf': 'ini',
  '.gitignore': 'ini',
  '.dockerignore': 'ini',
  '.editorconfig': 'ini',

  // Other
  '.log': 'plaintext',
  '.txt': 'plaintext'
}

const FILENAME_TO_LANGUAGE: Record<string, string> = {
  // Environment files
  '.env': 'ini',
  '.env.local': 'ini',
  '.env.development': 'ini',
  '.env.production': 'ini',
  '.env.example': 'ini',
  '.env.testing': 'ini',

  // JSON configs
  'composer.json': 'json',
  'package.json': 'json',
  'tsconfig.json': 'json',
  'jsconfig.json': 'json',

  // Other configs
  'dockerfile': 'dockerfile',
  'makefile': 'makefile'
}

/**
 * Get the Monaco language ID for a given file path
 */
export function getLanguageFromPath(filePath: string): string {
  // Get the filename (last part of path)
  const parts = filePath.split(/[/\\]/)
  const filename = parts[parts.length - 1].toLowerCase()

  // Check filename-based mappings first
  if (FILENAME_TO_LANGUAGE[filename]) {
    return FILENAME_TO_LANGUAGE[filename]
  }

  // Check for .env.* files
  if (filename.startsWith('.env')) {
    return 'ini'
  }

  // Special case for Blade templates
  if (filename.endsWith('.blade.php')) {
    return 'html' // Blade templates use HTML with embedded PHP
  }

  // Get extension
  const extMatch = filename.match(/\.[^.]+$/)
  const ext = extMatch ? extMatch[0].toLowerCase() : ''

  return EXTENSION_TO_LANGUAGE[ext] || 'plaintext'
}

/**
 * Get a file icon identifier based on file path
 * Returns a string that can be used to select the appropriate icon
 */
export function getFileIconType(filePath: string): string {
  const parts = filePath.split(/[/\\]/)
  const filename = parts[parts.length - 1].toLowerCase()

  // Special files
  if (filename === 'package.json') return 'npm'
  if (filename === 'composer.json') return 'composer'
  if (filename === 'tsconfig.json') return 'typescript'
  if (filename.startsWith('.env')) return 'env'
  if (filename === '.gitignore') return 'git'
  if (filename === 'dockerfile') return 'docker'

  // Blade templates
  if (filename.endsWith('.blade.php')) return 'blade'

  // Get extension
  const extMatch = filename.match(/\.[^.]+$/)
  const ext = extMatch ? extMatch[0].toLowerCase() : ''

  // Map extensions to icon types
  const iconMap: Record<string, string> = {
    '.php': 'php',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.vue': 'vue',
    '.html': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.json': 'json',
    '.md': 'markdown',
    '.sql': 'database',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.xml': 'xml',
    '.sh': 'shell',
    '.log': 'log',
    '.txt': 'text'
  }

  return iconMap[ext] || 'file'
}

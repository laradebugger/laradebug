import iconAssociations from './icon_associations.json'

interface IconAssociation {
  value: {
    name: string
    pattern?: string
    icon: string
    iconColor?: string
    priority?: string
    fileNames?: string
  }
}

interface IconResult {
  icon: string
  color: string
}

// Pre-process regex associations sorted by priority (highest first)
const regexAssociations: Array<{ regex: RegExp; icon: string; color: string; priority: number }> = []

// Build regex associations from the JSON
const associations = iconAssociations.associations.associations
if (associations.regex) {
  for (const item of associations.regex as IconAssociation[]) {
    if (item.value.pattern) {
      try {
        regexAssociations.push({
          regex: new RegExp(item.value.pattern, 'i'),
          icon: item.value.icon.replace('/icons/files/', '').replace('.svg', ''),
          color: item.value.iconColor ? `#${item.value.iconColor}` : '#9E9E9E',
          priority: parseInt(item.value.priority || '0', 10)
        })
      } catch {
        // Invalid regex, skip
      }
    }
  }
}

// Sort by priority descending
regexAssociations.sort((a, b) => b.priority - a.priority)

// Common extension to icon mapping (fallback)
const extensionMap: Record<string, { icon: string; color: string }> = {
  // PHP
  php: { icon: 'php', color: '#6181B6' },

  // JavaScript/TypeScript
  js: { icon: 'javascript', color: '#F7DF1E' },
  mjs: { icon: 'javascript', color: '#F7DF1E' },
  cjs: { icon: 'javascript', color: '#F7DF1E' },
  ts: { icon: 'typescript', color: '#3178C6' },
  tsx: { icon: 'typescript', color: '#3178C6' },
  jsx: { icon: 'javascript', color: '#61DAFB' },

  // Vue
  vue: { icon: 'vue', color: '#42B883' },

  // Web
  html: { icon: 'html', color: '#E44D26' },
  htm: { icon: 'html', color: '#E44D26' },
  css: { icon: 'css', color: '#1572B6' },
  scss: { icon: 'sass', color: '#CD6799' },
  sass: { icon: 'sass', color: '#CD6799' },
  less: { icon: 'less', color: '#1D365D' },

  // Data
  json: { icon: 'json', color: '#F5C518' },
  yaml: { icon: 'yaml', color: '#CB171E' },
  yml: { icon: 'yaml', color: '#CB171E' },
  xml: { icon: 'xml', color: '#F16529' },
  csv: { icon: 'csv', color: '#00A300' },

  // Config
  env: { icon: 'envs', color: '#4CAF50' },
  ini: { icon: 'settings', color: '#9E9E9E' },
  toml: { icon: 'toml', color: '#9C4221' },

  // Markdown
  md: { icon: 'markdown', color: '#083FA1' },
  mdx: { icon: 'mdx', color: '#F9AC00' },

  // Images
  svg: { icon: 'svg', color: '#FFB13B' },
  png: { icon: 'image', color: '#89CFF0' },
  jpg: { icon: 'image', color: '#89CFF0' },
  jpeg: { icon: 'image', color: '#89CFF0' },
  gif: { icon: 'image', color: '#89CFF0' },
  ico: { icon: 'image', color: '#89CFF0' },
  webp: { icon: 'image', color: '#89CFF0' },

  // Documents
  pdf: { icon: 'pdf', color: '#FF0000' },
  doc: { icon: 'word', color: '#2B579A' },
  docx: { icon: 'word', color: '#2B579A' },
  xls: { icon: 'excel', color: '#217346' },
  xlsx: { icon: 'excel', color: '#217346' },

  // Shell
  sh: { icon: 'shell', color: '#4EAA25' },
  bash: { icon: 'shell', color: '#4EAA25' },
  zsh: { icon: 'shell', color: '#4EAA25' },

  // Git
  gitignore: { icon: 'git', color: '#F05032' },
  gitattributes: { icon: 'git', color: '#F05032' },

  // Database
  sql: { icon: 'sql', color: '#00758F' },
  sqlite: { icon: 'sqlite', color: '#003B57' },

  // Lock files
  lock: { icon: 'lock', color: '#9E9E9E' },

  // Log
  log: { icon: 'log', color: '#9E9E9E' },

  // Text
  txt: { icon: 'text', color: '#9E9E9E' },
}

// Special filename mappings
const filenameMap: Record<string, { icon: string; color: string }> = {
  'package.json': { icon: 'nodejs', color: '#339933' },
  'package-lock.json': { icon: 'nodejs', color: '#339933' },
  'composer.json': { icon: 'composer', color: '#885630' },
  'composer.lock': { icon: 'composer', color: '#885630' },
  '.env': { icon: 'envs', color: '#EDB321' },
  '.env.example': { icon: 'envs', color: '#EDB321' },
  '.env.local': { icon: 'envs', color: '#EDB321' },
  '.env.production': { icon: 'envs', color: '#EDB321' },
  '.env.development': { icon: 'envs', color: '#EDB321' },
  '.env.testing': { icon: 'envs', color: '#EDB321' },
  '.gitignore': { icon: 'git', color: '#F05032' },
  '.gitattributes': { icon: 'git', color: '#F05032' },
  'dockerfile': { icon: 'docker', color: '#2496ED' },
  'docker-compose.yml': { icon: 'docker', color: '#2496ED' },
  'docker-compose.yaml': { icon: 'docker', color: '#2496ED' },
  'readme.md': { icon: 'readme', color: '#083FA1' },
  'readme': { icon: 'readme', color: '#083FA1' },
  'license': { icon: 'license', color: '#4CAF50' },
  'license.md': { icon: 'license', color: '#4CAF50' },
  'license.txt': { icon: 'license', color: '#4CAF50' },
  'tsconfig.json': { icon: 'tsconfig', color: '#3178C6' },
  'vite.config.ts': { icon: 'vite', color: '#646CFF' },
  'vite.config.js': { icon: 'vite', color: '#646CFF' },
  'tailwind.config.js': { icon: 'tailwindcss', color: '#06B6D4' },
  'tailwind.config.ts': { icon: 'tailwindcss', color: '#06B6D4' },
  'postcss.config.js': { icon: 'postcss', color: '#DD3A0A' },
  '.eslintrc': { icon: 'eslint', color: '#4B32C3' },
  '.eslintrc.js': { icon: 'eslint', color: '#4B32C3' },
  '.eslintrc.json': { icon: 'eslint', color: '#4B32C3' },
  '.prettierrc': { icon: 'prettier', color: '#F7B93E' },
  'artisan': { icon: 'artisan', color: '#FF2D20' },
}

const defaultIcon: IconResult = { icon: 'file', color: '#9E9E9E' }

export function getFileIcon(filename: string): IconResult {
  const lowerFilename = filename.toLowerCase()

  // 1. Check exact filename match
  if (filenameMap[lowerFilename]) {
    return filenameMap[lowerFilename]
  }

  // 2. Try regex patterns (sorted by priority)
  for (const { regex, icon, color } of regexAssociations) {
    if (regex.test(filename)) {
      return { icon, color }
    }
  }

  // 3. Check extension
  const ext = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() : ''
  if (ext && extensionMap[ext]) {
    return extensionMap[ext]
  }

  // 4. Check for blade.php special case
  if (filename.endsWith('.blade.php')) {
    return { icon: 'blade', color: '#F05340' }
  }

  return defaultIcon
}

export function getFileIconPath(filename: string): string {
  const { icon } = getFileIcon(filename)
  return `/icons/files/${icon}.svg`
}

export function getFileIconColor(filename: string): string {
  const { color } = getFileIcon(filename)
  return color
}

// Folder icon mappings (using actual icon names from assets/icons/folders)
const folderIconMap: Record<string, string> = {
  // Common folders
  'src': 'src',
  'source': 'src',
  'app': 'app',
  'lib': 'lib',
  'libs': 'lib',
  'vendor': 'composer',
  'node_modules': 'node',

  // Config
  'config': 'config',
  'conf': 'config',
  'configuration': 'config',

  // Assets
  'assets': 'images',
  'images': 'images',
  'img': 'images',
  'icons': 'icons',
  'fonts': 'fonts',
  'css': 'styles',
  'styles': 'styles',
  'sass': 'sass',
  'scss': 'sass',
  'less': 'less',

  // JavaScript/TypeScript
  'js': 'js',
  'javascript': 'js',
  'ts': 'ts',
  'typescript': 'ts',

  // Components
  'components': 'components',
  'component': 'components',
  'views': 'views',
  'pages': 'views',
  'layouts': 'layouts',
  'layout': 'layouts',

  // Backend
  'controllers': 'controllers',
  'controller': 'controllers',
  'models': 'models',
  'model': 'models',
  'middleware': 'middleware',
  'services': 'server',
  'service': 'server',
  'providers': 'providers',

  // Database
  'database': 'db',
  'db': 'db',
  'migrations': 'db',
  'seeders': 'seed',
  'seeds': 'seed',

  // Tests
  'tests': 'tests',
  'test': 'tests',
  '__tests__': 'tests',
  'spec': 'tests',
  'specs': 'tests',

  // Docs
  'docs': 'docs',
  'doc': 'docs',
  'documentation': 'docs',

  // Build
  'build': 'dist',
  'dist': 'dist',
  'out': 'dist',
  'output': 'dist',

  // Resources
  'resources': 'resource',
  'resource': 'resource',
  'lang': 'i18n',
  'locales': 'i18n',
  'i18n': 'i18n',

  // Laravel specific
  'routes': 'routes',
  'storage': 'storage',
  'exceptions': 'error',
  'events': 'events',
  'jobs': 'job',
  'mail': 'mailers',
  'notifications': 'notification',
  'rules': 'rules',
  'casts': 'class',
  'queue': 'queue',

  // Vue/React
  'composables': 'hook',
  'hooks': 'hook',
  'stores': 'pinia',
  'store': 'pinia',
  'plugins': 'plugin',
  'plugin': 'plugin',
  'helpers': 'helper',
  'helper': 'helper',

  // Git
  '.git': 'git',
  '.github': 'github',
  '.gitlab': 'gitlab',

  // IDE
  '.vscode': 'vscode',
  '.idea': 'idea',

  // Other
  'api': 'api',
  'scripts': 'scripts',
  'tmp': 'temp',
  'temp': 'temp',
  'cache': 'temp',
  'logs': 'logs',
  'log': 'logs',

  // Frameworks
  'vue': 'vue',
  'react': 'react',
  'angular': 'angular',
  'svelte': 'svelte',
  'next': 'next',
  'nuxt': 'nuxt',

  // Tools
  'docker': 'docker',
  '.docker': 'docker',
  'kubernetes': 'kubernetes',
  'k8s': 'kubernetes',
  'terraform': 'terraform',
  'ansible': 'ansible',
  'ci': 'ci',
  '.circleci': 'circleci',

  // Other common
  'shared': 'shared',
  'common': 'shared',
  'core': 'core',
  'server': 'server',
  'client': 'client',
  'admin': 'admin',
  'public': 'global',
  'private': 'private',
  'internal': 'internal',
  'examples': 'examples',
  'demo': 'examples',
  'ui': 'ui',
  'screens': 'screens',
  'navigation': 'navigation',
  'redux': 'redux',
  'graphql': 'graphql',
  'queries': 'queries',
  'mutations': 'graphql',
  'resolvers': 'resolver',
  'prisma': 'prisma',
  'drizzle': 'drizzle',
}

const defaultFolderIcon = 'folder'

export function getFolderIcon(folderName: string): string {
  const lowerName = folderName.toLowerCase()
  return folderIconMap[lowerName] || defaultFolderIcon
}

export function getFolderIconPath(folderName: string, isOpen: boolean = false): string {
  const icon = getFolderIcon(folderName)
  const folder = isOpen ? 'foldersOpen' : 'folders'
  return `/icons/${folder}/${icon}.svg`
}

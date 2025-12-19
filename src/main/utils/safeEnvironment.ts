/**
 * Utility for filtering sensitive environment variables from child processes.
 * Prevents accidental leakage of API keys, passwords, tokens, etc.
 */

// Cached result - environment doesn't change during runtime
let cachedSafeEnv: NodeJS.ProcessEnv | null = null

// Essential environment variables that should always be included
const ALLOW_LIST = new Set([
  'PATH',
  'HOME',
  'USER',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TERM',
  'SHELL',
  'TMPDIR',
  'TMP',
  'TEMP',
  'COLORTERM',
  'EDITOR',
  'VISUAL',
  'PAGER',
  'LESS',
  'HOSTNAME',
  'PWD',
  'OLDPWD',
  'LOGNAME',
  'DISPLAY',
  'XDG_RUNTIME_DIR',
  'XDG_DATA_HOME',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME'
])

// Patterns that indicate sensitive data - order matters for performance (common first)
const SENSITIVE_PATTERNS: RegExp[] = [
  // Common sensitive keywords (case-insensitive, word boundaries)
  /password/i,
  /passwd/i,
  /secret/i,
  /private/i,
  /credential/i,
  /auth/i,

  // API keys - matches API_KEY, APIKEY, _API_KEY, etc.
  /api[_-]?key/i,
  /_key$/i,
  /^key_/i,

  // Tokens - matches TOKEN, ACCESS_TOKEN, _TOKEN, etc.
  /token/i,

  // Certificates and signing
  /certificate/i,
  /cert$/i,
  /signing/i,
  /encrypt/i,

  // Cloud provider prefixes
  /^AWS_/,
  /^AZURE_/,
  /^GCP_/,
  /^GOOGLE_/,
  /^DIGITALOCEAN_/,
  /^DO_/,
  /^HEROKU_/,
  /^VERCEL_/,
  /^NETLIFY_/,
  /^CLOUDFLARE_/,

  // CI/CD and version control
  /^GITHUB_/,
  /^GITLAB_/,
  /^BITBUCKET_/,
  /^CIRCLECI_/,
  /^TRAVIS_/,
  /^JENKINS_/,
  /^CI_/,

  // AI providers
  /^OPENAI/i,
  /^ANTHROPIC/i,
  /^COHERE/i,
  /^HUGGING/i,
  /^REPLICATE/i,
  /^MISTRAL/i,

  // Database connection strings
  /^DATABASE_URL$/i,
  /^REDIS_URL$/i,
  /^MONGO.*_URI$/i,
  /^POSTGRES.*_URL$/i,
  /^MYSQL.*_URL$/i,
  /^DB_PASS/i,

  // Payment and services
  /^STRIPE_/,
  /^PAYPAL_/,
  /^TWILIO_/,
  /^SENDGRID_/,
  /^MAILGUN_/,
  /^SLACK_/,
  /^DISCORD_/,

  // SSH and encryption keys
  /^SSH_/,
  /^GPG_/,
  /^PGP_/,
  /RSA/i,
  /DSA/i,

  // Session and JWT
  /session/i,
  /^JWT_/i,
  /^COOKIE_/i,

  // Webhook and callback URLs (often contain tokens)
  /webhook/i,
  /callback.*secret/i
]

/**
 * Check if an environment variable key is sensitive
 */
function isSensitiveKey(key: string): boolean {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(key))
}

/**
 * Get a filtered copy of environment variables safe for child processes.
 * Results are cached since process.env doesn't change during runtime.
 *
 * @param bustCache - Force recalculation (useful for testing)
 */
export function getSafeEnvironment(bustCache = false): NodeJS.ProcessEnv {
  if (cachedSafeEnv && !bustCache) {
    return cachedSafeEnv
  }

  const safeEnv: NodeJS.ProcessEnv = {}

  for (const [key, value] of Object.entries(globalThis.process.env)) {
    // Always include allowed variables
    if (ALLOW_LIST.has(key)) {
      safeEnv[key] = value
      continue
    }

    // Exclude sensitive variables
    if (isSensitiveKey(key)) {
      continue
    }

    // Include everything else
    safeEnv[key] = value
  }

  cachedSafeEnv = safeEnv
  return safeEnv
}

/**
 * Clear the cached environment (for testing purposes)
 */
export function clearEnvironmentCache(): void {
  cachedSafeEnv = null
}

/**
 * Check if a specific key would be filtered out
 * Useful for debugging and testing
 */
export function wouldBeFiltered(key: string): boolean {
  if (ALLOW_LIST.has(key)) {
    return false
  }
  return isSensitiveKey(key)
}

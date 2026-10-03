import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getSafeEnvironment, clearEnvironmentCache, wouldBeFiltered } from '../safeEnvironment'

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(globalThis.process, 'platform', { value: platform, configurable: true })
}

describe('safeEnvironment', () => {
  let originalEnv: NodeJS.ProcessEnv
  const originalPlatform = globalThis.process.platform

  beforeEach(() => {
    originalEnv = { ...globalThis.process.env }
    // PATH is only augmented on macOS; pin the platform so these tests give the
    // same result on any machine. The macOS behaviour has its own block below.
    setPlatform('linux')
    clearEnvironmentCache()
  })

  afterEach(() => {
    globalThis.process.env = originalEnv
    setPlatform(originalPlatform)
    clearEnvironmentCache()
  })

  describe('PATH augmentation on macOS', () => {
    beforeEach(() => {
      setPlatform('darwin')
    })

    it('should put common PHP locations before the original PATH', () => {
      globalThis.process.env = { PATH: '/usr/bin:/bin', HOME: '/Users/test' }

      const entries = getSafeEnvironment(true).PATH!.split(':')

      expect(entries.slice(-2)).toEqual(['/usr/bin', '/bin'])
      expect(entries).toContain('/opt/homebrew/bin')
      expect(entries).toContain('/usr/local/bin')
      expect(entries).toContain('/Users/test/Library/Application Support/Herd/bin')
      expect(entries.indexOf('/opt/homebrew/bin')).toBeLessThan(entries.indexOf('/usr/bin'))
    })

    it('should not repeat a directory that is already on the PATH', () => {
      globalThis.process.env = { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/test' }

      const entries = getSafeEnvironment(true).PATH!.split(':')

      expect(entries.filter((entry) => entry === '/opt/homebrew/bin')).toHaveLength(1)
    })

    it('should skip the home-based locations when HOME is not set', () => {
      globalThis.process.env = { PATH: '/usr/bin' }

      const entries = getSafeEnvironment(true).PATH!.split(':')

      expect(entries.some((entry) => entry.includes('Herd'))).toBe(false)
      expect(entries.some((entry) => entry.startsWith('/Library'))).toBe(false)
      expect(entries).toContain('/opt/homebrew/bin')
    })
  })

  describe('getSafeEnvironment', () => {
    it('should always include allowed system variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        HOME: '/home/user',
        USER: 'testuser',
        LANG: 'en_US.UTF-8',
        TERM: 'xterm-256color',
        SHELL: '/bin/zsh'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.HOME).toBe('/home/user')
      expect(safeEnv.USER).toBe('testuser')
      expect(safeEnv.LANG).toBe('en_US.UTF-8')
      expect(safeEnv.TERM).toBe('xterm-256color')
      expect(safeEnv.SHELL).toBe('/bin/zsh')
    })

    it('should include non-sensitive variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        MY_APP_NAME: 'TestApp',
        DEBUG_MODE: 'true',
        LOG_LEVEL: 'info',
        NODE_ENV: 'development'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.MY_APP_NAME).toBe('TestApp')
      expect(safeEnv.DEBUG_MODE).toBe('true')
      expect(safeEnv.LOG_LEVEL).toBe('info')
      expect(safeEnv.NODE_ENV).toBe('development')
    })

    it('should filter out password-related variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        DB_PASSWORD: 'secret123',
        MYSQL_PASSWORD: 'pass456',
        PASSWORD: 'hidden',
        MY_PASSWD: 'test'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.DB_PASSWORD).toBeUndefined()
      expect(safeEnv.MYSQL_PASSWORD).toBeUndefined()
      expect(safeEnv.PASSWORD).toBeUndefined()
      expect(safeEnv.MY_PASSWD).toBeUndefined()
    })

    it('should filter out API key variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        API_KEY: 'key123',
        OPENAI_API_KEY: 'sk-test',
        MY_API_KEY: 'test-key',
        APIKEY: 'another-key',
        STRIPE_KEY: 'sk_test',
        PRIVATE_KEY: 'private'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.API_KEY).toBeUndefined()
      expect(safeEnv.OPENAI_API_KEY).toBeUndefined()
      expect(safeEnv.MY_API_KEY).toBeUndefined()
      expect(safeEnv.APIKEY).toBeUndefined()
      expect(safeEnv.STRIPE_KEY).toBeUndefined()
      expect(safeEnv.PRIVATE_KEY).toBeUndefined()
    })

    it('should filter out token variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        ACCESS_TOKEN: 'token123',
        GITHUB_TOKEN: 'ghp_xxx',
        AUTH_TOKEN: 'auth123',
        BEARER_TOKEN: 'bearer',
        JWT_TOKEN: 'jwt.token.here'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.ACCESS_TOKEN).toBeUndefined()
      expect(safeEnv.GITHUB_TOKEN).toBeUndefined()
      expect(safeEnv.AUTH_TOKEN).toBeUndefined()
      expect(safeEnv.BEARER_TOKEN).toBeUndefined()
      expect(safeEnv.JWT_TOKEN).toBeUndefined()
    })

    it('should filter out secret variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        APP_SECRET: 'secret',
        CLIENT_SECRET: 'clientsecret',
        MY_SECRET: 'hidden',
        SECRET_VALUE: 'value'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.APP_SECRET).toBeUndefined()
      expect(safeEnv.CLIENT_SECRET).toBeUndefined()
      expect(safeEnv.MY_SECRET).toBeUndefined()
      expect(safeEnv.SECRET_VALUE).toBeUndefined()
    })

    it('should filter out cloud provider variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        AWS_ACCESS_KEY_ID: 'AKIA...',
        AWS_SECRET_ACCESS_KEY: 'secret',
        AZURE_CLIENT_ID: 'client',
        GCP_PROJECT_ID: 'project',
        GOOGLE_APPLICATION_CREDENTIALS: '/path/to/creds',
        DIGITALOCEAN_TOKEN: 'token',
        HEROKU_API_KEY: 'key',
        VERCEL_TOKEN: 'token'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.AWS_ACCESS_KEY_ID).toBeUndefined()
      expect(safeEnv.AWS_SECRET_ACCESS_KEY).toBeUndefined()
      expect(safeEnv.AZURE_CLIENT_ID).toBeUndefined()
      expect(safeEnv.GCP_PROJECT_ID).toBeUndefined()
      expect(safeEnv.GOOGLE_APPLICATION_CREDENTIALS).toBeUndefined()
      expect(safeEnv.DIGITALOCEAN_TOKEN).toBeUndefined()
      expect(safeEnv.HEROKU_API_KEY).toBeUndefined()
      expect(safeEnv.VERCEL_TOKEN).toBeUndefined()
    })

    it('should filter out AI provider variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        OPENAI_API_KEY: 'sk-test',
        ANTHROPIC_API_KEY: 'ant-key',
        COHERE_API_KEY: 'cohere',
        HUGGINGFACE_TOKEN: 'hf_token',
        REPLICATE_API_TOKEN: 'replicate'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.OPENAI_API_KEY).toBeUndefined()
      expect(safeEnv.ANTHROPIC_API_KEY).toBeUndefined()
      expect(safeEnv.COHERE_API_KEY).toBeUndefined()
      expect(safeEnv.HUGGINGFACE_TOKEN).toBeUndefined()
      expect(safeEnv.REPLICATE_API_TOKEN).toBeUndefined()
    })

    it('should filter out database URL variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        DATABASE_URL: 'postgres://user:pass@host/db',
        REDIS_URL: 'redis://localhost:6379',
        MONGODB_URI: 'mongodb://localhost/test',
        DB_PASSWORD: 'password'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.DATABASE_URL).toBeUndefined()
      expect(safeEnv.REDIS_URL).toBeUndefined()
      expect(safeEnv.MONGODB_URI).toBeUndefined()
      expect(safeEnv.DB_PASSWORD).toBeUndefined()
    })

    it('should filter out auth-related variables', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        AUTH_SECRET: 'secret',
        OAUTH_CLIENT_ID: 'client',
        AUTH_CALLBACK_URL: 'http://localhost/callback'
      }

      const safeEnv = getSafeEnvironment(true)

      expect(safeEnv.PATH).toBe('/usr/bin')
      expect(safeEnv.AUTH_SECRET).toBeUndefined()
      expect(safeEnv.OAUTH_CLIENT_ID).toBeUndefined()
      expect(safeEnv.AUTH_CALLBACK_URL).toBeUndefined()
    })

    it('should cache results on subsequent calls', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        TEST_VAR: 'value1'
      }

      const first = getSafeEnvironment(true)
      expect(first.TEST_VAR).toBe('value1')

      // Modify env (simulating change that shouldn't affect cached result)
      globalThis.process.env.TEST_VAR = 'value2'
      globalThis.process.env.NEW_VAR = 'new'

      const second = getSafeEnvironment() // Uses cache
      expect(second.TEST_VAR).toBe('value1') // Still cached
      expect(second.NEW_VAR).toBeUndefined() // Not in cache

      // Bust cache
      const third = getSafeEnvironment(true)
      expect(third.TEST_VAR).toBe('value2')
      expect(third.NEW_VAR).toBe('new')
    })
  })

  describe('wouldBeFiltered', () => {
    it('should return false for allowed variables', () => {
      expect(wouldBeFiltered('PATH')).toBe(false)
      expect(wouldBeFiltered('HOME')).toBe(false)
      expect(wouldBeFiltered('USER')).toBe(false)
    })

    it('should return true for sensitive variables', () => {
      expect(wouldBeFiltered('API_KEY')).toBe(true)
      expect(wouldBeFiltered('DB_PASSWORD')).toBe(true)
      expect(wouldBeFiltered('GITHUB_TOKEN')).toBe(true)
      expect(wouldBeFiltered('APP_SECRET')).toBe(true)
    })

    it('should return false for normal variables', () => {
      expect(wouldBeFiltered('APP_NAME')).toBe(false)
      expect(wouldBeFiltered('DEBUG')).toBe(false)
      expect(wouldBeFiltered('LOG_LEVEL')).toBe(false)
    })
  })

  describe('clearEnvironmentCache', () => {
    it('should clear the cache', () => {
      globalThis.process.env = {
        PATH: '/usr/bin',
        TEST: 'first'
      }

      const first = getSafeEnvironment(true)
      expect(first.TEST).toBe('first')

      globalThis.process.env.TEST = 'second'

      // Still cached
      expect(getSafeEnvironment().TEST).toBe('first')

      // Clear and get fresh
      clearEnvironmentCache()
      expect(getSafeEnvironment().TEST).toBe('second')
    })
  })
})

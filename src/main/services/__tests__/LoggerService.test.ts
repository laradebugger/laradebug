import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LoggerService, logger, ChildLogger } from '../LoggerService'

describe('LoggerService', () => {
  let consoleSpy: {
    debug: ReturnType<typeof vi.spyOn>
    info: ReturnType<typeof vi.spyOn>
    warn: ReturnType<typeof vi.spyOn>
    error: ReturnType<typeof vi.spyOn>
  }

  beforeEach(() => {
    // Mock NODE_ENV to be development for debug tests
    vi.stubEnv('NODE_ENV', 'development')
    consoleSpy = {
      debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
      info: vi.spyOn(console, 'info').mockImplementation(() => {}),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
      error: vi.spyOn(console, 'error').mockImplementation(() => {})
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  describe('logging methods', () => {
    it('should call console.info for info level', () => {
      const loggerInstance = new LoggerService()
      loggerInstance.info('test info')
      expect(consoleSpy.info).toHaveBeenCalled()
      expect(consoleSpy.info.mock.calls[0][0]).toMatch(/\[INFO\].*test info/)
    })

    it('should call console.warn for warn level', () => {
      const loggerInstance = new LoggerService()
      loggerInstance.warn('test warning')
      expect(consoleSpy.warn).toHaveBeenCalled()
      expect(consoleSpy.warn.mock.calls[0][0]).toMatch(/\[WARN\].*test warning/)
    })

    it('should call console.error for error level', () => {
      const loggerInstance = new LoggerService()
      loggerInstance.error('test error')
      expect(consoleSpy.error).toHaveBeenCalled()
      expect(consoleSpy.error.mock.calls[0][0]).toMatch(/\[ERROR\].*test error/)
    })

    it('should pass additional arguments', () => {
      const loggerInstance = new LoggerService()
      loggerInstance.info('message', { data: 'test' }, 123)
      expect(consoleSpy.info).toHaveBeenCalledWith(
        expect.any(String),
        { data: 'test' },
        123
      )
    })
  })

  describe('log level filtering', () => {
    it('should log info when level is info', () => {
      const loggerInstance = new LoggerService('info')
      loggerInstance.info('info message')
      expect(consoleSpy.info).toHaveBeenCalled()
    })

    it('should log warn when level is info', () => {
      const loggerInstance = new LoggerService('info')
      loggerInstance.warn('warn message')
      expect(consoleSpy.warn).toHaveBeenCalled()
    })

    it('should log error when level is info', () => {
      const loggerInstance = new LoggerService('info')
      loggerInstance.error('error message')
      expect(consoleSpy.error).toHaveBeenCalled()
    })

    it('should only log error when level is error', () => {
      const loggerInstance = new LoggerService('error')
      loggerInstance.info('info')
      loggerInstance.warn('warn')
      loggerInstance.error('error')

      expect(consoleSpy.info).not.toHaveBeenCalled()
      expect(consoleSpy.warn).not.toHaveBeenCalled()
      expect(consoleSpy.error).toHaveBeenCalled()
    })

    it('should only log warn and above when level is warn', () => {
      const loggerInstance = new LoggerService('warn')
      loggerInstance.info('info')
      loggerInstance.warn('warn')
      loggerInstance.error('error')

      expect(consoleSpy.info).not.toHaveBeenCalled()
      expect(consoleSpy.warn).toHaveBeenCalled()
      expect(consoleSpy.error).toHaveBeenCalled()
    })
  })

  describe('setLevel and getLevel', () => {
    it('should get and set log level', () => {
      const loggerInstance = new LoggerService('info')
      expect(loggerInstance.getLevel()).toBe('info')

      loggerInstance.setLevel('warn')
      expect(loggerInstance.getLevel()).toBe('warn')
    })
  })

  describe('child logger', () => {
    it('should create a child logger with prefix', () => {
      const loggerInstance = new LoggerService('info')
      const child = loggerInstance.child('TestModule')

      expect(child).toBeInstanceOf(ChildLogger)
    })

    it('should prefix messages in child logger', () => {
      const loggerInstance = new LoggerService('info')
      const child = loggerInstance.child('TestModule')

      child.info('child message')

      expect(consoleSpy.info).toHaveBeenCalled()
      expect(consoleSpy.info.mock.calls[0][0]).toMatch(/\[TestModule\].*child message/)
    })
  })

  describe('singleton instance', () => {
    it('should export a singleton logger instance', () => {
      expect(logger).toBeInstanceOf(LoggerService)
    })
  })
})

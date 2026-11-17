import { describe, it, expect, vi } from 'vitest'
import {
  isValidPhpClassName,
  isValidPhpIdentifier,
  escapeForPhpString,
  sanitizeClassName,
  validatePhpClassName,
  validateProjectPath,
  isValidProjectPath,
  ValidationError
} from '../validation'
import { existsSync } from 'fs'

// Mock fs module for path validation tests
vi.mock('fs', () => ({
  existsSync: vi.fn()
}))

describe('validation', () => {
  describe('isValidPhpClassName', () => {
    it('should accept valid simple class names', () => {
      expect(isValidPhpClassName('User')).toBe(true)
      expect(isValidPhpClassName('MyClass')).toBe(true)
      expect(isValidPhpClassName('user')).toBe(true)
      expect(isValidPhpClassName('_PrivateClass')).toBe(true)
      expect(isValidPhpClassName('Class123')).toBe(true)
    })

    it('should accept valid namespaced class names', () => {
      expect(isValidPhpClassName('App\\Models\\User')).toBe(true)
      expect(isValidPhpClassName('Illuminate\\Support\\Facades\\DB')).toBe(true)
      expect(isValidPhpClassName('My\\Deep\\Namespace\\Class')).toBe(true)
    })

    it('should reject invalid class names', () => {
      expect(isValidPhpClassName('')).toBe(false)
      expect(isValidPhpClassName('123Class')).toBe(false)
      expect(isValidPhpClassName('My-Class')).toBe(false)
      expect(isValidPhpClassName('My Class')).toBe(false)
      expect(isValidPhpClassName('class@name')).toBe(false)
    })

    it('should reject class names with injection attempts', () => {
      expect(isValidPhpClassName("User'; DROP TABLE users;--")).toBe(false)
      expect(isValidPhpClassName('User\`id\`')).toBe(false)
      expect(isValidPhpClassName('User$(whoami)')).toBe(false)
      expect(isValidPhpClassName('User\n\rInjection')).toBe(false)
    })

    it('should reject class names with invalid backslash usage', () => {
      expect(isValidPhpClassName('\\User')).toBe(false)
      expect(isValidPhpClassName('User\\')).toBe(false)
      expect(isValidPhpClassName('App\\\\User')).toBe(false)
      expect(isValidPhpClassName('\\\\')).toBe(false)
    })

    it('should reject non-string inputs', () => {
      expect(isValidPhpClassName(null as unknown as string)).toBe(false)
      expect(isValidPhpClassName(undefined as unknown as string)).toBe(false)
      expect(isValidPhpClassName(123 as unknown as string)).toBe(false)
      expect(isValidPhpClassName({} as unknown as string)).toBe(false)
    })

    it('should reject overly long class names', () => {
      const longName = 'A'.repeat(501)
      expect(isValidPhpClassName(longName)).toBe(false)
      expect(isValidPhpClassName('A'.repeat(500))).toBe(true)
    })
  })

  describe('isValidPhpIdentifier', () => {
    it('should accept valid identifiers', () => {
      expect(isValidPhpIdentifier('variable')).toBe(true)
      expect(isValidPhpIdentifier('_private')).toBe(true)
      expect(isValidPhpIdentifier('var123')).toBe(true)
      expect(isValidPhpIdentifier('camelCase')).toBe(true)
      expect(isValidPhpIdentifier('snake_case')).toBe(true)
    })

    it('should reject invalid identifiers', () => {
      expect(isValidPhpIdentifier('')).toBe(false)
      expect(isValidPhpIdentifier('123var')).toBe(false)
      expect(isValidPhpIdentifier('var-name')).toBe(false)
      expect(isValidPhpIdentifier('var name')).toBe(false)
      expect(isValidPhpIdentifier('App\\User')).toBe(false) // Namespaces not allowed
    })

    it('should reject non-string inputs', () => {
      expect(isValidPhpIdentifier(null as unknown as string)).toBe(false)
      expect(isValidPhpIdentifier(undefined as unknown as string)).toBe(false)
    })
  })

  describe('escapeForPhpString', () => {
    it('should escape single quotes', () => {
      expect(escapeForPhpString("it's")).toBe("it\\'s")
      expect(escapeForPhpString("'test'")).toBe("\\'test\\'")
    })

    it('should escape backslashes', () => {
      expect(escapeForPhpString('path\\to\\file')).toBe('path\\\\to\\\\file')
    })

    it('should escape both together', () => {
      expect(escapeForPhpString("it's a path\\here")).toBe("it\\'s a path\\\\here")
    })

    it('should handle empty strings', () => {
      expect(escapeForPhpString('')).toBe('')
    })
  })

  describe('sanitizeClassName', () => {
    it('should return escaped class name for valid input', () => {
      expect(sanitizeClassName('User')).toBe('User')
      expect(sanitizeClassName('App\\Models\\User')).toBe('App\\\\Models\\\\User')
    })

    it('should throw error for invalid class name', () => {
      expect(() => sanitizeClassName('')).toThrow('Invalid PHP class name')
      expect(() => sanitizeClassName('123Invalid')).toThrow('Invalid PHP class name')
      expect(() => sanitizeClassName("User'; DROP--")).toThrow('Invalid PHP class name')
    })
  })

  describe('validatePhpClassName', () => {
    it('should not throw for valid class names', () => {
      expect(() => validatePhpClassName('User')).not.toThrow()
      expect(() => validatePhpClassName('App\\Models\\User')).not.toThrow()
    })

    it('should throw ValidationError for empty class name', () => {
      expect(() => validatePhpClassName('')).toThrow(ValidationError)
    })

    it('should throw ValidationError for too long class name', () => {
      const longName = 'A'.repeat(501)
      expect(() => validatePhpClassName(longName)).toThrow(ValidationError)
      expect(() => validatePhpClassName(longName)).toThrow('too long')
    })

    it('should throw ValidationError for invalid characters', () => {
      expect(() => validatePhpClassName('User-Name')).toThrow(ValidationError)
      expect(() => validatePhpClassName('User-Name')).toThrow('invalid characters')
    })

    it('should throw ValidationError for consecutive backslashes', () => {
      expect(() => validatePhpClassName('App\\\\User')).toThrow(ValidationError)
      expect(() => validatePhpClassName('App\\\\User')).toThrow('consecutive backslashes')
    })

    it('should throw ValidationError for leading/trailing backslash', () => {
      expect(() => validatePhpClassName('\\User')).toThrow(ValidationError)
      expect(() => validatePhpClassName('User\\')).toThrow(ValidationError)
    })

    it('should include field name in ValidationError', () => {
      try {
        validatePhpClassName('')
        expect.fail('Should have thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError)
        expect((error as ValidationError).field).toBe('className')
      }
    })
  })

  describe('ValidationError', () => {
    it('should have correct properties', () => {
      const error = new ValidationError('Test message', 'testField', 'testValue')
      expect(error.message).toBe('Test message')
      expect(error.field).toBe('testField')
      expect(error.value).toBe('testValue')
      expect(error.name).toBe('ValidationError')
    })

    it('should be instanceof Error', () => {
      const error = new ValidationError('Test', 'field', null)
      expect(error).toBeInstanceOf(Error)
    })
  })

  describe('project paths', () => {
    // Processes get the path as their working directory, never through a shell or in source,
    // so any folder name the Mac allows works
    const unusual = [
      '/Users/dev/Sites/shop $(beta)',
      '/Users/dev/Sites/{client}; shop',
      '/Users/dev/Sites/`quoted`',
      "/Users/dev/Sites/O'Brien",
      '/Users/dev/Sites/a..b',
      '/Users/dev/Sites/shop\\backslash'
    ]

    it('accepts folder names with shell or quote characters', () => {
      vi.mocked(existsSync).mockReturnValue(true)
      for (const path of unusual) {
        expect(() => validateProjectPath(path), path).not.toThrow()
        expect(isValidProjectPath(path), path).toBe(true)
      }
    })

    it('refuses a relative path, a .. step, a NUL or a line break', () => {
      vi.mocked(existsSync).mockReturnValue(true)
      for (const path of [
        'Sites/shop',
        '/Users/dev/Sites/../etc',
        '/Users/dev/Sites/shop/..',
        '/Users/dev/Sites/sh\0op',
        '/Users/dev/Sites/sh\nop'
      ]) {
        expect(() => validateProjectPath(path), JSON.stringify(path)).toThrow(ValidationError)
        expect(isValidProjectPath(path), JSON.stringify(path)).toBe(false)
      }
    })
  })
})

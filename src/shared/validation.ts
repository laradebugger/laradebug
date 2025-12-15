import { existsSync } from 'fs'
import { isAbsolute, join } from 'path'

/**
 * Validation utilities for securing input before use in PHP execution
 */

/**
 * Valid PHP class name pattern
 * - Must start with letter or underscore
 * - Can contain letters, numbers, underscores, and backslashes (for namespaces)
 */
const PHP_CLASS_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_\\]*$/

/**
 * Valid PHP identifier pattern (variable names, function names)
 * - Must start with letter or underscore
 * - Can contain letters, numbers, and underscores
 */
const PHP_IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/**
 * Dangerous characters that should not appear in paths
 */
const DANGEROUS_PATH_CHARS = /[`$(){};\n\r]/

/**
 * Validates that a path is a legitimate Laravel project path
 * @param projectPath - The path to validate
 * @returns true if the path is valid, false otherwise
 */
export function isValidProjectPath(projectPath: string): boolean {
  // Must be an absolute path
  if (!isAbsolute(projectPath)) {
    return false
  }

  // Must not contain dangerous characters
  if (DANGEROUS_PATH_CHARS.test(projectPath)) {
    return false
  }

  // Must not contain path traversal attempts
  if (projectPath.includes('..')) {
    return false
  }

  // Must exist as a directory
  if (!existsSync(projectPath)) {
    return false
  }

  // Must have composer.json (indicates a PHP project)
  const composerPath = join(projectPath, 'composer.json')
  if (!existsSync(composerPath)) {
    return false
  }

  // Must have artisan file (indicates a Laravel project)
  const artisanPath = join(projectPath, 'artisan')
  if (!existsSync(artisanPath)) {
    return false
  }

  return true
}

/**
 * Validates that a class name is a valid PHP class name
 * @param className - The class name to validate
 * @returns true if valid, false otherwise
 */
export function isValidPhpClassName(className: string): boolean {
  if (!className || typeof className !== 'string') {
    return false
  }

  // Must not be empty or too long
  if (className.length === 0 || className.length > 500) {
    return false
  }

  // Must match PHP class name pattern
  if (!PHP_CLASS_NAME_PATTERN.test(className)) {
    return false
  }

  // Must not have consecutive backslashes
  if (className.includes('\\\\')) {
    return false
  }

  // Must not start or end with backslash
  if (className.startsWith('\\') || className.endsWith('\\')) {
    return false
  }

  return true
}

/**
 * Validates that a string is a valid PHP identifier
 * @param identifier - The identifier to validate
 * @returns true if valid, false otherwise
 */
export function isValidPhpIdentifier(identifier: string): boolean {
  if (!identifier || typeof identifier !== 'string') {
    return false
  }

  if (identifier.length === 0 || identifier.length > 200) {
    return false
  }

  return PHP_IDENTIFIER_PATTERN.test(identifier)
}

/**
 * Escapes a string for safe use in single-quoted PHP strings
 * @param str - The string to escape
 * @returns Escaped string safe for PHP single quotes
 */
export function escapeForPhpString(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

/**
 * Sanitizes a project path for use in PHP scripts
 * Throws an error if the path is invalid
 * @param projectPath - The path to sanitize
 * @returns The sanitized path
 * @throws Error if path is invalid
 */
export function sanitizeProjectPath(projectPath: string): string {
  if (!isValidProjectPath(projectPath)) {
    throw new Error(`Invalid project path: ${projectPath}`)
  }
  return escapeForPhpString(projectPath)
}

/**
 * Sanitizes a class name for use in PHP scripts
 * Throws an error if the class name is invalid
 * @param className - The class name to sanitize
 * @returns The sanitized class name
 * @throws Error if class name is invalid
 */
export function sanitizeClassName(className: string): string {
  if (!isValidPhpClassName(className)) {
    throw new Error(`Invalid PHP class name: ${className}`)
  }
  // Class names don't need escaping if they pass validation
  // but we escape backslashes for use in PHP strings
  return className.replace(/\\/g, '\\\\')
}

/**
 * Error class for validation failures
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly field: string,
    public readonly value: unknown
  ) {
    super(message)
    this.name = 'ValidationError'
  }
}

/**
 * Validates project path and throws ValidationError if invalid
 */
export function validateProjectPath(projectPath: string): void {
  if (!projectPath) {
    throw new ValidationError('Project path is required', 'projectPath', projectPath)
  }

  if (!isAbsolute(projectPath)) {
    throw new ValidationError('Project path must be absolute', 'projectPath', projectPath)
  }

  if (DANGEROUS_PATH_CHARS.test(projectPath)) {
    throw new ValidationError(
      'Project path contains invalid characters',
      'projectPath',
      projectPath
    )
  }

  if (projectPath.includes('..')) {
    throw new ValidationError(
      'Project path cannot contain path traversal',
      'projectPath',
      projectPath
    )
  }

  if (!existsSync(projectPath)) {
    throw new ValidationError('Project path does not exist', 'projectPath', projectPath)
  }

  const composerPath = join(projectPath, 'composer.json')
  if (!existsSync(composerPath)) {
    throw new ValidationError(
      'Project path is not a valid PHP project (missing composer.json)',
      'projectPath',
      projectPath
    )
  }
}

/**
 * Validates PHP class name and throws ValidationError if invalid
 */
export function validatePhpClassName(className: string): void {
  if (!className) {
    throw new ValidationError('Class name is required', 'className', className)
  }

  if (typeof className !== 'string') {
    throw new ValidationError('Class name must be a string', 'className', className)
  }

  if (className.length > 500) {
    throw new ValidationError('Class name is too long', 'className', className)
  }

  if (!PHP_CLASS_NAME_PATTERN.test(className)) {
    throw new ValidationError('Class name contains invalid characters', 'className', className)
  }

  if (className.includes('\\\\')) {
    throw new ValidationError(
      'Class name cannot contain consecutive backslashes',
      'className',
      className
    )
  }

  if (className.startsWith('\\') || className.endsWith('\\')) {
    throw new ValidationError(
      'Class name cannot start or end with backslash',
      'className',
      className
    )
  }
}

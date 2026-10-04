import runnerTemplate from '../runner/laradebug-runner.php?raw'
import type { ValueCaptureSettings } from '../../shared/types'

export interface RunnerOptions {
  mode: 'tinker' | 'result'
  captureSql: boolean
  captureHttp: boolean
  resultMode?: 'auto' | 'all' | 'explicit'
  valueLimits?: ValueCaptureSettings
}

// Linux allows 128 KB per argument and the runner itself is about 10 KB
export const MAX_CODE_BYTES = 100 * 1024

export class CodeTooLargeError extends Error {
  constructor() {
    super('Code is too large to run (limit 100 KB)')
    this.name = 'CodeTooLargeError'
  }
}

/**
 * The runner text with the user's code and the options embedded, ready for
 * `php artisan tinker --execute`. The leading `<?php` is removed because
 * Tinker's --execute takes code, not a file.
 */
export function buildRunnerSource(code: string, options: RunnerOptions): string {
  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    throw new CodeTooLargeError()
  }
  return runnerTemplate
    .replace(/^<\?php\s*/, '')
    .replaceAll('__LD_CODE__', Buffer.from(code, 'utf8').toString('base64'))
    .replaceAll('__LD_OPTIONS__', Buffer.from(JSON.stringify(options), 'utf8').toString('base64'))
}

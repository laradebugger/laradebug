import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('../LoggerService', () => ({
  logger: { error: () => {}, debug: () => {}, info: () => {} }
}))

// a folder that passes as a PHP project
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'laradebug-env-'))
  writeFileSync(join(dir, 'composer.json'), '{}')
  return dir
}

describe('AutocompleteService.getStringKeys(env)', () => {
  it('returns the names in .env and no part of a value, multi-line keys included', async () => {
    const dir = project()
    writeFileSync(
      join(dir, '.env'),
      'APP_KEY=base64:abc=\nJWT_KEY="-----BEGIN PRIVATE KEY-----\nq9Zt3TcAbQ==\n-----END PRIVATE KEY-----"\nAFTER=1\n'
    )
    const { AutocompleteService } = await import('../AutocompleteService')
    const names = await new AutocompleteService().getStringKeys('env', dir)
    expect(names).toEqual(['APP_KEY', 'JWT_KEY', 'AFTER'])
  })

  it('a project without a .env has no names', async () => {
    const dir = project()
    const { AutocompleteService } = await import('../AutocompleteService')
    expect(await new AutocompleteService().getStringKeys('env', dir)).toEqual([])
  })
})

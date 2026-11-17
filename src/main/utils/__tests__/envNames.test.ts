import { describe, it, expect } from 'vitest'
import { envNames } from '../envNames'

describe('envNames', () => {
  it('the names of a plain .env, with export, comments and empty values', () => {
    expect(
      envNames('APP_NAME=Laravel\n# a comment\nexport APP_ENV=local\n\nEMPTY=\n  INDENTED = x\n')
    ).toEqual(['APP_NAME', 'APP_ENV', 'EMPTY', 'INDENTED'])
  })

  it('never a line inside a multi-line quoted value, even one shaped like NAME=', () => {
    const env = [
      'APP_KEY=base64:abc=',
      'JWT_KEY="-----BEGIN PRIVATE KEY-----',
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC',
      'q9Zt3TcAbQ==',
      'FAKE_NAME=inside',
      '-----END PRIVATE KEY-----"',
      "SINGLE='line one",
      'OTHER=still inside',
      "line three'",
      'AFTER=yes'
    ].join('\n')
    expect(envNames(env)).toEqual(['APP_KEY', 'JWT_KEY', 'SINGLE', 'AFTER'])
  })

  it('a quoted value closed on its own line, an escaped quote, and a trailing comment', () => {
    expect(envNames('A="one" # note\nB="say \\"hi\\""\nC=\'x\'\nD=done')).toEqual([
      'A',
      'B',
      'C',
      'D'
    ])
    expect(envNames('A="open \\" still\nB=inside"\nC=after')).toEqual(['A', 'C'])
  })
})

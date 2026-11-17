import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { join, relative, resolve } from 'path'

const root = resolve(__dirname, '../../../..')

/** Shapes of real credentials; the fakes in tests are far shorter */
const SECRET_SHAPES: [string, RegExp][] = [
  ['GitHub fine-grained token', /github_pat_[A-Za-z0-9_]{40,}/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}/],
  ['Anthropic key', /sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{60,}/],
  ['OpenAI key', /\bsk-(proj-)?[A-Za-z0-9_-]{40,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=\s]{200,}/]
]

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'public' ? [] : files(path)
    return /\.(ts|vue|js|php|json|ya?ml)$/.test(name) ? [path] : []
  })
}

describe('no credentials in the source', () => {
  const checked = [
    ...files(join(root, 'src')),
    join(root, 'electron-builder.yml'),
    join(root, 'package.json'),
    ...files(join(root, '.github'))
  ]

  it.each(SECRET_SHAPES)('has no %s', (_label, shape) => {
    const hits = checked.filter((f) => shape.test(readFileSync(f, 'utf8')))
    expect(hits.map((f) => relative(root, f))).toEqual([])
  })

  it('reads releases from the public repo, with no token in the feed', () => {
    const builder = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
    expect(builder).toMatch(/owner: Laradebugger\s+repo: laradebug/)
    expect(builder).not.toMatch(/private:\s*true/)
    const updater = readFileSync(join(root, 'src/main/services/UpdateService.ts'), 'utf8')
    expect(updater).not.toMatch(/GH_TOKEN\s*=/)
  })
})

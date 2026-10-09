import { describe, it, expect, beforeAll } from 'vitest'
import { mkdtempSync, writeFileSync, symlinkSync, mkdirSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { readDiskFiles } from '../diskFiles'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const pdf = (pages: number, pad = 0) =>
  Buffer.from(
    `%PDF-1.7\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj\n`).join('')}<< /Type /Pages /Count ${pages} >>\n${' '.repeat(pad)}%%EOF`
  )

let dir: string
const at = (name: string) => join(dir, name)
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'laradebug-disk-'))
  writeFileSync(at('notes.php'), "<?php\necho 'hi';\n")
  writeFileSync(at('long.log'), Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n'))
  writeFileSync(at('blob.dat'), Buffer.from([0x41, 0x00, 0x42]))
  writeFileSync(at('latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9])) // "café" in latin-1
  writeFileSync(at('big.txt'), 'x'.repeat(300 * 1024))
  writeFileSync(at('.env'), 'APP_KEY=secret')
  symlinkSync(at('.env'), at('innocent.txt'))
  mkdirSync(at('folder'))
  writeFileSync(at('screenshot.txt'), PNG) // a PNG with the wrong name is still an image
  writeFileSync(at('fake.png'), 'just text') // and a text file named .png is text
  writeFileSync(at('huge.png'), Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))
  writeFileSync(at('report.pdf'), pdf(3))
  writeFileSync(at('huge.pdf'), pdf(1, 10 * 1024 * 1024))
})

const one = async (name: string) => (await readDiskFiles([at(name)]))[0]

describe('readDiskFiles', () => {
  it('a text file: its name (never the path), lines and a language from the extension', async () => {
    const r = await one('notes.php')
    expect(r).toMatchObject({
      ok: true,
      attachment: { kind: 'diskFile', name: 'notes.php', lines: 2, totalLines: 2, language: 'php' }
    })
    expect(JSON.stringify(r.ok && r.attachment)).not.toContain(dir)
  })

  it('a long file is cut to 2,000 lines, with the total kept', async () => {
    const r = await one('long.log')
    expect(r.ok && r.attachment).toMatchObject({ kind: 'diskFile', lines: 2000, totalLines: 3000 })
  })

  it('binary, not UTF-8, too big, a folder: refused, each with why', async () => {
    expect(await one('blob.dat')).toMatchObject({ ok: false, name: 'blob.dat', reason: 'not text' })
    expect(await one('latin.txt')).toMatchObject({ ok: false, reason: 'not text' })
    expect(await one('big.txt')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/256 KB/)
    })
    expect(await one('folder')).toMatchObject({ ok: false, reason: 'not a file' })
  })

  it('never a secret, by name or through a symlink to one', async () => {
    expect(await one('.env')).toMatchObject({ ok: false, reason: 'looks like a secret' })
    expect(await one('innocent.txt')).toMatchObject({ ok: false, reason: 'looks like a secret' })
  })

  it('images and PDFs by their bytes, not their names; each with its own limit', async () => {
    expect((await one('screenshot.txt')).ok && (await one('screenshot.txt'))).toMatchObject({
      attachment: {
        kind: 'image',
        name: 'screenshot.txt',
        mediaType: 'image/png',
        bytes: PNG.length
      }
    })
    const img = await one('screenshot.txt')
    expect(img.ok && img.attachment.kind === 'image' && img.attachment.data).toBe(
      PNG.toString('base64')
    )
    expect(await one('fake.png')).toMatchObject({ ok: true, attachment: { kind: 'diskFile' } })
    expect(await one('huge.png')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/5 MB/)
    })
    expect(await one('report.pdf')).toMatchObject({
      ok: true,
      attachment: { kind: 'pdf', name: 'report.pdf', pages: 3 }
    })
    expect(await one('huge.pdf')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/10 MB/)
    })
  })

  it('ten at a time', async () => {
    const paths = Array.from({ length: 12 }, () => at('notes.php'))
    const results = await readDiskFiles(paths)
    expect(results.filter((r) => r.ok)).toHaveLength(10)
    expect(results.slice(10)).toEqual([
      expect.objectContaining({ ok: false, reason: '10 files at a time' }),
      expect.objectContaining({ ok: false, reason: '10 files at a time' })
    ])
  })

  it('secrets a project blacklist would miss: every .env*, key folders, key contents, auth files', async () => {
    const home = mkdtempSync(join(tmpdir(), 'laradebug-home-'))
    const put = (rel: string, text: string) => {
      const full = join(home, rel)
      mkdirSync(join(full, '..'), { recursive: true })
      writeFileSync(full, text)
      return full
    }
    const secrets = [
      put('shop/.env.sail', 'DB_PASSWORD=x'),
      put('shop/.env.prod', 'APP_KEY=x'),
      put('.ssh/github', 'ssh-ed25519 AAAA'),
      put('.ssh/config', 'Host prod'),
      put('.aws/config', '[default]'),
      put('.kube/config', 'apiVersion: v1'),
      put('.docker/config.json', '{"auths":{}}'),
      put('.config/gh/hosts.yml', 'github.com:'),
      put('.gnupg/pubring.kbx', 'x'),
      put('.netrc', 'machine github.com password x'),
      put('.pgpass', 'localhost:5432:*:me:x'),
      put('.zsh_history', ': 1:0;export TOKEN=x'),
      put(
        'notes/deploy-key.txt',
        '-----BEGIN OPENSSH PRIVATE KEY-----\nb3Blbg==\n-----END OPENSSH PRIVATE KEY-----'
      )
    ]
    for (const path of secrets) {
      const [r] = await readDiskFiles([path])
      expect(r, path).toMatchObject({ ok: false, reason: 'looks like a secret' })
    }
  })

  it('a secret folder reached through a symlinked parent is still a secret', async () => {
    const home = mkdtempSync(join(tmpdir(), 'laradebug-home-'))
    mkdirSync(join(home, '.ssh'))
    writeFileSync(join(home, '.ssh', 'notes.txt'), 'harmless looking')
    symlinkSync(join(home, '.ssh'), join(home, 'keys'))
    expect((await readDiskFiles([join(home, 'keys', 'notes.txt')]))[0]).toMatchObject({
      ok: false,
      reason: 'looks like a secret'
    })
  })

  it('a FIFO is not a file (reading it would hang)', async () => {
    const fifo = join(dir, 'pipe')
    execFileSync('mkfifo', [fifo])
    expect(await one('pipe')).toMatchObject({ ok: false, reason: 'not a file' })
  })

  it('each file carries a short hash of its bytes: the same file twice matches, a namesake does not', async () => {
    const other = mkdtempSync(join(tmpdir(), 'laradebug-other-'))
    writeFileSync(join(other, 'notes.php'), "<?php\necho 'bye';\n")
    const [a, b, c] = await readDiskFiles([
      at('notes.php'),
      at('notes.php'),
      join(other, 'notes.php')
    ])
    const hash = (r: typeof a) => (r.ok && 'hash' in r.attachment ? r.attachment.hash : null)
    expect(hash(a)).toMatch(/^[0-9a-f]{12}$/)
    expect(hash(a)).toBe(hash(b))
    expect(hash(a)).not.toBe(hash(c))
  })
})

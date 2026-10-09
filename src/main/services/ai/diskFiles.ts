import { lstat, open, realpath } from 'fs/promises'
import { createHash } from 'crypto'
import { basename, extname } from 'path'
import type { DiskFileResult, ImageMediaType } from '../../../shared/types'
import { isBlacklisted } from './projectTools'

/**
 * Files the user picked or dropped for the assistant, read in main. Anywhere on disk, but only
 * regular files, never secrets (the model's own file tools' blacklist, on the path and on a
 * symlink's target), images and PDFs by their bytes, text only when it is UTF-8 without NULs.
 * The model gets the name, never the path.
 */

export const MAX_FILES = 10
const TEXT_BYTES = 256 * 1024
const IMAGE_BYTES = 5 * 1024 * 1024 // the Anthropic limit per image
const PDF_BYTES = 10 * 1024 * 1024
const MAX_LINES = 2000

const LANGUAGES: Record<string, string> = {
  php: 'php',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  vue: 'vue',
  json: 'json',
  sql: 'sql',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  xml: 'xml',
  html: 'html',
  css: 'css',
  sh: 'bash',
  py: 'python',
  csv: 'csv',
  log: 'text',
  txt: 'text'
}

function imageType(head: Buffer): ImageMediaType | null {
  if (
    head.length >= 8 &&
    head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png'
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    return 'image/jpeg'
  if (head.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (
    head.subarray(0, 4).toString('latin1') === 'RIFF' &&
    head.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp'
  return null
}

const isPdf = (head: Buffer) => head.subarray(0, 5).toString('latin1') === '%PDF-'

/** The page objects in a PDF, when they can be counted (not compressed into object streams) */
function pageCount(pdf: Buffer): number | null {
  const n = pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g)?.length ?? 0
  return n > 0 ? n : null
}

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`

// Folders that hold keys and tokens, wherever they are; names that are secrets on their own
const SECRET_DIRS = ['.ssh', '.gnupg', '.aws', '.kube', '.docker', '.azure', '.gcloud']
const SECRET_NAMES = ['.netrc', '.pgpass', '.git-credentials', '.my.cnf']

/** A path the assistant never sees: the project blacklist, plus what a home folder holds */
export function isSecretPath(path: string): boolean {
  if (isBlacklisted(path)) return true
  const parts = path.toLowerCase().split('/')
  const name = parts[parts.length - 1] ?? ''
  if (name.startsWith('.env')) return true // .env.example too, as the project blacklist has it
  if (SECRET_NAMES.includes(name) || name.endsWith('_history')) return true
  if (parts.some((p) => SECRET_DIRS.includes(p))) return true
  return parts.some((p, i) => p === '.config' && parts[i + 1] === 'gh')
}

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/

async function readOne(path: string): Promise<DiskFileResult> {
  const name = basename(path)
  const refuse = (reason: string): DiskFileResult => ({ path, ok: false, name, reason })
  try {
    if (isSecretPath(path)) return refuse('looks like a secret')
    // where it really is (a symlink, or a symlinked folder on the way) must pass too
    const real = await realpath(path)
    if (isSecretPath(real)) return refuse('looks like a secret')
    if (!(await lstat(real)).isFile()) return refuse('not a file')
    // one handle from here: what is checked is what is read
    const fh = await open(real, 'r')
    try {
      const info = await fh.stat()
      if (!info.isFile()) return refuse('not a file')
      const head = Buffer.alloc(16)
      await fh.read(head, 0, 16, 0)
      const image = imageType(head)
      const pdf = isPdf(head)
      const limit = image ? IMAGE_BYTES : pdf ? PDF_BYTES : TEXT_BYTES
      if (info.size > limit) {
        return refuse(limit === TEXT_BYTES ? `over ${TEXT_BYTES / 1024} KB` : `over ${mb(limit)}`)
      }
      // at most the limit and one byte: a file that grew since is refused, not read whole
      const buf = Buffer.alloc(Math.min(info.size, limit) + 1)
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
      if (bytesRead > limit) {
        return refuse(limit === TEXT_BYTES ? `over ${TEXT_BYTES / 1024} KB` : `over ${mb(limit)}`)
      }
      const bytes = buf.subarray(0, bytesRead)
      // the chip's identity: the same file picked and dropped is one chip; a namesake is another
      const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 12)

      if (image) {
        return {
          path,
          ok: true,
          attachment: {
            kind: 'image',
            name,
            mediaType: image,
            bytes: bytes.length,
            data: bytes.toString('base64'),
            hash
          }
        }
      }
      if (pdf) {
        return {
          path,
          ok: true,
          attachment: {
            kind: 'pdf',
            name,
            bytes: bytes.length,
            pages: pageCount(bytes),
            data: bytes.toString('base64'),
            hash
          }
        }
      }

      if (bytes.subarray(0, 8192).includes(0)) return refuse('not text')
      let text: string
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        return refuse('not text')
      }
      if (PRIVATE_KEY.test(text)) return refuse('looks like a secret')
      const all = text.replace(/\n$/, '').split('\n')
      const kept = all.slice(0, MAX_LINES)
      return {
        path,
        ok: true,
        attachment: {
          kind: 'diskFile',
          name,
          content: kept.join('\n'),
          lines: kept.length,
          totalLines: all.length,
          language: LANGUAGES[extname(name).slice(1).toLowerCase()] ?? 'text',
          hash
        }
      }
    } finally {
      await fh.close()
    }
  } catch {
    return refuse('could not be read')
  }
}

export async function readDiskFiles(paths: string[]): Promise<DiskFileResult[]> {
  const out: DiskFileResult[] = []
  for (const [i, path] of paths.entries()) {
    out.push(
      i < MAX_FILES
        ? await readOne(path)
        : { path, ok: false, name: basename(path), reason: `${MAX_FILES} files at a time` }
    )
  }
  return out
}

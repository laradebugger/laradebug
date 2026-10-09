import { lstat, open, readFile, realpath, stat } from 'fs/promises'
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

async function readOne(path: string): Promise<DiskFileResult> {
  const name = basename(path)
  const refuse = (reason: string): DiskFileResult => ({ path, ok: false, name, reason })
  try {
    if (isBlacklisted(path)) return refuse('looks like a secret')
    const link = await lstat(path)
    // a symlink is followed, and where it leads must pass too
    const target = link.isSymbolicLink() ? await realpath(path) : path
    if (target !== path && isBlacklisted(target)) return refuse('looks like a secret')
    const info = link.isSymbolicLink() ? await stat(target) : link
    if (!info.isFile()) return refuse('not a file')
    if (info.size > PDF_BYTES && info.size > IMAGE_BYTES) {
      // only its first bytes, to say which limit it broke
      const fh = await open(target, 'r')
      const head = Buffer.alloc(16)
      try {
        await fh.read(head, 0, 16, 0)
      } finally {
        await fh.close()
      }
      if (isPdf(head)) return refuse(`over ${mb(PDF_BYTES)}`)
      if (imageType(head)) return refuse(`over ${mb(IMAGE_BYTES)}`)
      return refuse(`over ${TEXT_BYTES / 1024} KB`)
    }
    const bytes = await readFile(target)
    const head = bytes.subarray(0, 16)

    const image = imageType(head)
    if (image) {
      if (bytes.length > IMAGE_BYTES) return refuse(`over ${mb(IMAGE_BYTES)}`)
      return {
        path,
        ok: true,
        attachment: {
          kind: 'image',
          name,
          mediaType: image,
          bytes: bytes.length,
          data: bytes.toString('base64')
        }
      }
    }
    if (isPdf(head)) {
      if (bytes.length > PDF_BYTES) return refuse(`over ${mb(PDF_BYTES)}`)
      return {
        path,
        ok: true,
        attachment: {
          kind: 'pdf',
          name,
          bytes: bytes.length,
          pages: pageCount(bytes),
          data: bytes.toString('base64')
        }
      }
    }

    if (bytes.length > TEXT_BYTES) return refuse(`over ${TEXT_BYTES / 1024} KB`)
    if (bytes.subarray(0, 8192).includes(0)) return refuse('not text')
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return refuse('not text')
    }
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
        language: LANGUAGES[extname(name).slice(1).toLowerCase()] ?? 'text'
      }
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

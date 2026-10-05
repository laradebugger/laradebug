import type { MigrationAnswer, MigrationRequest } from './types'

/** What the model sends with propose_migration */
export interface MigrationInput {
  description: string
  name: string
  source: string
}

const NAME = /^[a-z][a-z0-9_]{2,80}$/
const MAX_BYTES = 100 * 1024
/** A file this feature writes: database/migrations/<timestamp>_<name>.php, nothing else */
export const MIGRATION_PATH = /^database\/migrations\/\d{4}_\d{2}_\d{2}_\d{6}_[a-z0-9_]+\.php$/

export function migrationInputError(input: MigrationInput): string | null {
  if (!input.description?.trim()) return 'a one-line description is required'
  if (!NAME.test(input.name ?? '')) {
    return 'the name must be snake_case: a lowercase letter, then letters, digits or _, 3 to 81 characters (e.g. add_last_seen_at_to_users)'
  }
  const source = input.source ?? ''
  if (!source.trimStart().startsWith('<?php'))
    return 'the source must be the whole file, starting with <?php'
  if (!source.includes('extends Migration')) {
    return 'the source must be a Laravel migration: a class that extends Migration'
  }
  if (!/function\s+up\s*\(/.test(source)) return 'the migration needs an up() method'
  if (new TextEncoder().encode(source).length > MAX_BYTES) return 'the source is over 100 KB'
  return null
}

const two = (n: number) => String(n).padStart(2, '0')
const STAMP = /^(\d{4})_(\d{2})_(\d{2})_(\d{2})(\d{2})(\d{2})_/

/** `2026_10_05_101500_<name>.php`, local time, at least a second after the newest existing file */
export function migrationFileName(name: string, now: Date, existing: string[]): string {
  let at = now.getTime()
  for (const file of existing) {
    const m = STAMP.exec(file)
    if (!m) continue
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    if (t >= at) at = t + 1000
  }
  const d = new Date(at)
  const stamp = `${d.getFullYear()}_${two(d.getMonth() + 1)}_${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  return `${stamp}_${name}.php`
}

/** The SQL migrate --pretend printed: `⇂ sql` lines (Laravel 10+), else `name: sql` lines */
export function pretendSql(output: string): string[] {
  const lines = output
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim())
  const arrows = lines.filter((l) => l.startsWith('⇂ ')).map((l) => l.slice(2).trim())
  if (arrows.length) return arrows
  return lines
    .map((l) => /^[A-Za-z0-9_]+:\s+(.+)$/.exec(l)?.[1]?.trim() ?? '')
    .filter((l) => l !== '')
}

/** The body of up(), by brace counting from its first `{` */
function upBody(source: string): string {
  const start = source.search(/function\s+up\s*\(/)
  if (start === -1) return ''
  const open = source.indexOf('{', start)
  if (open === -1) return ''
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i)
  }
  return source.slice(open + 1)
}

const MORE_THAN_SCHEMA =
  /\bDB::|::query\s*\(|::where\s*\(|::all\s*\(|::find\s*\(|->get\s*\(|->update\s*\(|->insert\s*\(|->delete\s*\(|\bforeach\b|\bwhile\b|\bif\s*\(/

/** up() reads or changes data, or branches on the database's state: --pretend shows only part of it */
export function doesMoreThanSchema(source: string): boolean {
  return MORE_THAN_SCHEMA.test(upBody(source))
}

export function migrationAnswerText(a: MigrationAnswer): string {
  switch (a.outcome) {
    case 'written':
      return `written ${a.path}; not run yet`
    case 'editing':
      return `written ${a.path}; the user is editing it in the editor and runs it themselves`
    case 'migrated':
      return `written ${a.path} and migrated (${a.ms} ms)`
    case 'migrateFailed': {
      const output = a.output.split('\n').slice(0, 10).join('\n').trim()
      return `written ${a.path}; migrating it failed: ${a.error}${output ? `\n${output}` : ''}`
    }
  }
}

/** Production or an SSH target: the card writes the file, nothing runs */
export function migrationGated(
  r: Pick<MigrationRequest, 'production' | 'target'> & { breakGlass?: boolean }
): boolean {
  return (!!r.production && !r.breakGlass) || r.target === 'ssh'
}

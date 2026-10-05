import { z } from 'zod'
import { readFile, readdir } from 'fs/promises'
import { join, relative, resolve, isAbsolute } from 'path'
import type { Tool } from 'ai'
import type { ChatRun } from './events'
import type { ToolRequestOutcome } from './toolRequests'
import type { ModelQueryResult, PretendResult, TableDescription } from '../../../shared/types'
import {
  migrationInputError,
  migrationAnswerText,
  type MigrationInput
} from '../../../shared/migration'
import { migrationLedger } from './migrationLedger'
import { singleDdl, statementKind, tablesIn, writeVerb } from '../../../shared/sql'
import { parseStageable } from '../../../shared/sqlStage'
import { summarizeRun, DECLINED_TEXT, CANCELLED_TEXT, STAGED_TEXT } from './runSummary'

// Files the AI may never read, by exact name
const BLACKLIST = [
  '.env',
  '.env.local',
  '.env.production',
  '.env.staging',
  '.env.testing',
  '.env.example',
  'auth.json',
  'credentials.json',
  '.git/config',
  'id_rsa',
  'id_ed25519',
  '.npmrc',
  '.pypirc'
]
// …and by substring anywhere in the path
const BLACKLIST_PATTERNS = ['secret', 'password', 'credential', 'private_key', '.pem', '.key']

export function isBlacklisted(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  const name = lower.split('/').pop() || ''
  return BLACKLIST.includes(name) || BLACKLIST_PATTERNS.some((p) => lower.includes(p))
}

/** The absolute path when `target` stays inside `base`, else null. */
export function withinProject(base: string, target: string): string | null {
  const full = isAbsolute(target) ? resolve(target) : resolve(base, target)
  const rel = relative(resolve(base), full)
  if (rel === '') return full
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  return full
}

export function runRequestText(outcome: ToolRequestOutcome): string {
  if (outcome.type === 'result') return summarizeRun(outcome.result)
  if (outcome.type === 'deny') return outcome.message ?? DECLINED_TEXT
  return CANCELLED_TEXT
}

/** One line for the activity row. */
export function describeToolResult(toolName: string, output: unknown): string {
  if (typeof output === 'string') {
    const first = output.split('\n')[0].slice(0, 200)
    if (toolName === 'database_describe' && !first.startsWith('error:')) {
      // "table sites (31 rows)" + the column count from the lines
      const columns = output.split('\n').filter((l) => l.startsWith('  ')).length
      const rows = /\((\d+|\?) rows?\)/.exec(first)?.[1] ?? '?'
      return `${columns} column${columns === 1 ? '' : 's'} · ${rows} rows`
    }
    if (toolName === 'database_query' && !first.startsWith('error:')) {
      const m = /^(\d+) rows? \(([\d.]+) ms\)/.exec(first)
      return m ? `${m[1]} row${m[1] === '1' ? '' : 's'} · ${m[2]} ms` : first
    }
    if (toolName.endsWith('propose_migration') && !first.startsWith('error:')) {
      return / and migrated/.test(first)
        ? 'migrated'
        : first.startsWith('written')
          ? 'written'
          : first
    }
    return first
  }
  if (!output || typeof output !== 'object') return ''
  const o = output as Record<string, unknown>
  if (typeof o.error === 'string') return o.error
  switch (toolName) {
    case 'read_file':
      return `${
        String(o.content ?? '')
          .replace(/\n$/, '')
          .split('\n').length
      } lines`
    case 'list_directory':
      return `${Array.isArray(o.files) ? o.files.length : 0} entries`
    case 'find_file':
      return `${Array.isArray(o.matches) ? o.matches.length : 0} matches`
    default:
      return JSON.stringify(output).slice(0, 200)
  }
}

export const EXECUTE_TINKER_DESCRIPTION =
  'Execute PHP code in Laravel Tinker. Use this to test code, query the database, or verify implementations. The user is asked to approve before it runs; the result includes expression results, printed output, warnings, exceptions and the SQL queries that ran.'

function failure(action: string, error: unknown): { error: string } {
  return { error: `${action}: ${error instanceof Error ? error.message : 'Unknown error'}` }
}

/** `denied` collects the call ids of runs the user did not let through, for the activity row's outcome */
export function createProjectTools(
  run: ChatRun,
  projectPath: string,
  denied?: Set<string>
): Record<string, Tool> {
  return {
    read_file: {
      description:
        'Read a file from the Laravel project. Sensitive files such as .env are blocked.',
      inputSchema: z.object({
        path: z.string().describe('Relative path from the project root, e.g. "app/Models/User.php"')
      }),
      execute: async ({ path }: { path: string }) => {
        if (isBlacklisted(path)) {
          return {
            error: 'Access denied: this file contains sensitive information and cannot be read'
          }
        }
        const full = withinProject(projectPath, path)
        if (!full) return { error: 'Access denied: path outside project directory' }
        try {
          const content = await readFile(full, 'utf-8')
          return { path, content: content.slice(0, 10000) }
        } catch (error) {
          return failure('Failed to read file', error)
        }
      }
    },
    list_directory: {
      description: 'List files in a directory of the project.',
      inputSchema: z.object({ path: z.string().describe('Relative path, e.g. "app/Models"') }),
      execute: async ({ path }: { path: string }) => {
        const full = withinProject(projectPath, path)
        if (!full) return { error: 'Access denied: path outside project directory' }
        try {
          const entries = await readdir(full, { withFileTypes: true })
          return {
            path,
            files: entries.map((e) => ({
              name: e.name,
              type: e.isDirectory() ? 'directory' : 'file'
            }))
          }
        } catch (error) {
          return failure('Failed to list directory', error)
        }
      }
    },
    find_file: {
      description: 'Search for files by name in the common Laravel directories.',
      inputSchema: z.object({
        filename: z.string().describe('Name or part of a name, e.g. "User"')
      }),
      execute: async ({ filename }: { filename: string }) => {
        const dirs = [
          'app/Models',
          'app/Http/Controllers',
          'database/migrations',
          'app/Services',
          'config',
          'routes'
        ]
        const needle = filename.toLowerCase()
        const matches: string[] = []
        for (const dir of dirs) {
          try {
            for (const entry of await readdir(join(projectPath, dir), { withFileTypes: true })) {
              if (entry.isFile() && entry.name.toLowerCase().includes(needle)) {
                matches.push(`${dir}/${entry.name}`)
              }
            }
          } catch {
            // directory missing in this project
          }
        }
        return { query: filename, matches: matches.slice(0, 20) }
      }
    },
    execute_tinker: {
      description: EXECUTE_TINKER_DESCRIPTION,
      inputSchema: z.object({ code: z.string().describe('PHP code to run (no <?php tag)') }),
      execute: async ({ code }: { code: string }, { toolCallId }: { toolCallId: string }) => {
        const outcome = await run.requests.request({
          id: toolCallId,
          conversationId: run.conversationId,
          kind: 'run',
          toolName: 'execute_tinker',
          input: { code },
          canAlwaysAllow: false,
          description: 'Run PHP in Tinker',
          projectPath
        })
        if (outcome.type !== 'result') denied?.add(toolCallId)
        return runRequestText(outcome)
      }
    }
  }
}

const CELL_MAX = 80
const TEXT_MAX = 8 * 1024

/** A table description as the model reads it */
export function describeTableText(d: TableDescription): string {
  const count = d.rowCount === null ? '? rows' : `${d.rowCount} rows`
  const fk = new Map(
    d.foreignKeys.map((k) => [k.column, `${k.referencedTable}.${k.referencedColumn}`])
  )
  const lines = d.columns.slice(0, 60).map((c) => {
    const parts = [c.name, c.type]
    if (c.isPrimary) parts.push('pk')
    if (c.nullable) parts.push('null')
    if (fk.has(c.name)) parts.push(`→ ${fk.get(c.name)}`)
    return `  ${parts.join(' ')}`
  })
  if (d.columns.length > 60) lines.push(`  … ${d.columns.length - 60} more columns`)
  const out = [`table ${d.table} (${count})`, 'columns:', ...lines]
  if (d.timestamps.length) out.push(`timestamps: ${d.timestamps.join(', ')}`)
  return out.join('\n')
}

/** A bounded result as a markdown table the model reads */
export function queryResultText(r: ModelQueryResult): string {
  const cell = (v: unknown): string => {
    const text =
      v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return (text.length > CELL_MAX ? `${text.slice(0, CELL_MAX)}…` : text)
      .replace(/\|/g, '\\|')
      .replace(/\n/g, ' ')
  }
  const head = `${r.rows.length} row${r.rows.length === 1 ? '' : 's'} (${r.ms} ms)${r.truncated ? ', more not shown' : ''}`
  if (r.rows.length === 0) return head
  const lines = [
    head,
    `| ${r.columns.join(' | ')} |`,
    `| ${r.columns.map(() => '---').join(' | ')} |`,
    ...r.rows.map((row) => `| ${r.columns.map((c) => cell(row[c])).join(' | ')} |`)
  ]
  let text = lines.join('\n')
  if (text.length > TEXT_MAX) text = `${text.slice(0, TEXT_MAX)}\n… cut at 8 KB`
  return text
}

const DESCRIBE_DESCRIPTION =
  'Describe a table of the project database: its columns with types and keys, foreign keys, approximate row count and timestamp columns. Call it before querying a table you have not seen.'
const QUERY_DESCRIPTION =
  'Run one read-only SQL statement (SELECT, SHOW, EXPLAIN, DESCRIBE, PRAGMA lookup) on the project database and read up to 50 rows. Aggregate or filter instead of selecting everything. Writes are not run here.'

const WRITE_DESCRIPTION =
  'Propose one UPDATE, DELETE or INSERT on the project database. It is run in a transaction and rolled back first; the user sees the statement and how many rows it changes, and commits it, stages it in the grid, or declines. Never use Tinker to change data. DDL (CREATE, ALTER, DROP, TRUNCATE) is never run here: propose a migration with propose_migration. On a production database writes are refused unless the user allowed them for the project.'

/** While the project is in break glass: production and one DDL statement run here too */
const WRITE_DESCRIPTION_BREAK_GLASS =
  'Propose one statement on the project database: an UPDATE, DELETE or INSERT, or — the project is in break glass — one DDL statement (DROP, ALTER, TRUNCATE, CREATE, RENAME). Production is allowed. A write is dry-run first where a rollback can undo it; DDL is not dry-run. The user sees the statement on a card and commits it or declines. Never use Tinker to change data.'

const SUPERSEDED_TEXT = 'superseded by a later proposal with the same name'

const MIGRATION_DESCRIPTION =
  'Propose a schema change as a Laravel migration: the whole file, an anonymous class that extends Migration with up() and down(), where down() undoes up(). One change per migration. Describe the table first. It is previewed with migrate --pretend and shown to the user, who writes it, writes and runs it, opens it in the editor, or declines. A proposal with the same name revises the last one; use a new name for a separate change. A migration that has run is never edited: propose a follow-up migration instead. Never change the schema with SQL.'

const VERB_WORDS = { update: 'Update', delete: 'Delete', insert: 'Insert', ddl: 'Run' } as const
const PAST = { update: 'changed', delete: 'deleted', insert: 'inserted', ddl: 'ran' } as const

/**
 * The database tools, present only while the run carries the drawer's connection. `outcomes`
 * collects the call ids of writes the user declined or staged, for the activity row.
 */
export function createDatabaseTools(
  run: ChatRun,
  outcomes?: { denied?: Set<string>; staged?: Set<string> }
): Record<string, Tool> {
  const ctx = run.database
  const db = run.db
  if (!ctx || !db) return {}
  // The tools are made per message: their descriptions follow break glass as it is now
  const glassAtStart = run.breakGlass?.active(ctx.projectPath) === true
  const tools: Record<string, Tool> = {
    database_describe: {
      description: DESCRIBE_DESCRIPTION,
      inputSchema: z.object({ table: z.string().describe('The table name, e.g. "users"') }),
      execute: async ({ table }: { table: string }) => {
        try {
          return describeTableText(await db.describe(ctx, table))
        } catch (error) {
          return `error: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    },
    database_query: {
      description: QUERY_DESCRIPTION,
      inputSchema: z.object({ sql: z.string().describe('One read-only SQL statement') }),
      execute: async ({ sql }: { sql: string }) => {
        const kind = statementKind(sql)
        if (kind !== 'read') {
          return kind === 'multi'
            ? 'error: one statement at a time'
            : 'error: only reads run here (SELECT, SHOW, EXPLAIN, DESCRIBE, PRAGMA); writes go through database_write'
        }
        try {
          return queryResultText(await db.query(ctx, sql))
        } catch (error) {
          return `error: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    },
    database_write: {
      description: glassAtStart ? WRITE_DESCRIPTION_BREAK_GLASS : WRITE_DESCRIPTION,
      inputSchema: z.object({
        sql: z
          .string()
          .describe(
            glassAtStart
              ? 'One UPDATE, DELETE, INSERT or DDL statement'
              : 'One UPDATE, DELETE or INSERT statement'
          )
      }),
      execute: async ({ sql }: { sql: string }, { toolCallId }: { toolCallId: string }) => {
        // Break glass for this project, asked now and again at Commit: it may end in between
        const glass = () => run.breakGlass?.active(ctx.projectPath) === true
        const kind = writeVerb(sql)
        const ddl = kind ? null : singleDdl(sql)
        if (!kind && !(ddl && glass())) {
          return statementKind(sql) === 'ddl'
            ? 'error: only one UPDATE, DELETE or INSERT statement runs here; a schema change is a migration: call propose_migration with the whole migration file'
            : 'error: only one UPDATE, DELETE or INSERT statement runs here; ask the user to run anything else'
        }
        // Production: refused before anything runs, unless the project allows it or broke glass
        const env = await db.environment(ctx)
        const production = env.assessment.production ? env.assessment.reasons : null
        if (production && !env.allowWrites && !glass()) {
          return `error: this database counts as production (${production.join('; ')}). Data changes from the assistant are off for this project; the user can allow them in the project menu, or run the statement themselves`
        }
        // What break glass unlocked: Commit checks it again
        const unlocked = !!ddl || (!!production && !env.allowWrites)
        const table = tablesIn(sql)[0] ?? null
        // The dry run: in a transaction, rolled back — the card shows what it would do; skipped
        // where a rollback cannot undo it, and for DDL, which commits on its own
        let affected: number | null = null
        let dryRunMs = 0
        let error: string | null = null
        let notDryRun: string | null = null
        if (ddl) {
          notDryRun = 'DDL commits on its own'
        } else {
          try {
            const dry = await db.dryRun(ctx, sql)
            affected = dry.affected
            dryRunMs = dry.ms
            notDryRun = dry.notDryRun
          } catch (e) {
            error = e instanceof Error ? e.message : String(e)
          }
        }
        // Stageable only when the dry run changed exactly the rows the statement names by key
        let stageable = false
        if (!ddl && !error && !notDryRun && table && kind !== 'insert' && affected !== null) {
          try {
            const pk = (await db.describe(ctx, table)).columns.filter((c) => c.isPrimary)
            const staged = pk.length === 1 ? parseStageable(sql, pk[0].name) : null
            stageable = !!staged && new Set(staged.keys.map(String)).size === affected
          } catch {
            stageable = false
          }
        }
        const description = ddl
          ? `${ddl[0].toUpperCase()}${ddl.slice(1)} ${table ?? ''}`.trimEnd()
          : `${VERB_WORDS[kind!]} ${table ?? 'rows'}`
        const outcome = await run.requests.request({
          id: toolCallId,
          conversationId: run.conversationId,
          kind: 'write',
          toolName: 'database_write',
          input: { sql },
          canAlwaysAllow: false,
          description,
          projectPath: run.projectPath ?? ctx.projectPath,
          write: {
            sql,
            table,
            kind: kind ?? 'ddl',
            affected,
            dryRunMs,
            error,
            notDryRun,
            production,
            stageable,
            breakGlass: unlocked
          }
        })
        if (outcome.type === 'commit') {
          // Asked once: what runs under break glass is logged even if it ends while it runs
          const glassAtCommit = glass()
          if (unlocked && !glassAtCommit) {
            return 'error: break glass ended before Commit; nothing ran. The user can break glass again, or run it themselves'
          }
          const entry = {
            project: ctx.projectPath,
            kind: ddl ? ('ddl' as const) : ('write' as const),
            sql,
            connection: ctx.connection ?? null,
            database: ctx.database ?? null,
            conversationId: run.conversationId
          }
          const started = Date.now()
          try {
            // A failed commit throws, so both providers record the call as failed
            const done = ddl
              ? { affected: null as number | null, ms: (await db.runDdl(ctx, sql)).ms }
              : await db.affecting(ctx, sql, notDryRun ? null : affected)
            if (glassAtCommit) {
              void run.breakGlass?.record({
                ...entry,
                affected: done.affected,
                ok: true,
                ms: done.ms
              })
            }
            return ddl
              ? `ran ${ddl} (${done.ms} ms)`
              : `${PAST[kind!]} ${done.affected} row${done.affected === 1 ? '' : 's'} (${done.ms} ms)`
          } catch (e) {
            if (glassAtCommit) {
              void run.breakGlass?.record({
                ...entry,
                ok: false,
                error: e instanceof Error ? e.message : String(e),
                ms: Date.now() - started
              })
            }
            throw e
          }
        }
        if (outcome.type === 'stage') {
          outcomes?.staged?.add(toolCallId)
          return STAGED_TEXT
        }
        outcomes?.denied?.add(toolCallId)
        return outcome.type === 'deny' ? (outcome.message ?? DECLINED_TEXT) : CANCELLED_TEXT
      }
    }
  }
  const migrations = run.migrations
  if (migrations) {
    tools.propose_migration = {
      description: glassAtStart
        ? MIGRATION_DESCRIPTION.replace(' Never change the schema with SQL.', '')
        : MIGRATION_DESCRIPTION,
      inputSchema: z.object({
        description: z.string().describe('One line, e.g. "Add last_seen_at to users"'),
        name: z.string().describe('snake_case, e.g. "add_last_seen_at_to_users"'),
        source: z.string().describe('The whole migration file, starting with <?php')
      }),
      execute: async (input: MigrationInput, { toolCallId }: { toolCallId: string }) => {
        const bad = migrationInputError(input)
        if (bad) return `error: ${bad}`
        const projectPath = ctx.projectPath
        // The file a written proposal left is the one this one replaces, so its name is free
        const last = migrationLedger.last(run.conversationId, input.name)
        const replaceable = last?.state === 'written' ? last.path : null
        const clash = (await migrations.existing(projectPath)).find(
          (f) => f.endsWith(`_${input.name}.php`) && `database/migrations/${f}` !== replaceable
        )
        if (clash) {
          return `error: database/migrations/${clash} already exists; pick another name, or propose a follow-up migration`
        }
        // The preview runs the migration's PHP (Laravel requires the file and calls up()): never on
        // production or an SSH target, and locally on its own only for plain Schema calls
        const env = await db.environment(ctx)
        let preview: PretendResult
        const glass = run.breakGlass?.active(ctx.projectPath) === true
        if ((env.assessment.production && !glass) || ctx.ssh) {
          const where = ctx.ssh ? 'an SSH target' : 'production'
          preview = {
            sql: [],
            output: '',
            ms: 0,
            note: null,
            driver: null,
            held: `the preview runs the migration's PHP, which never runs on ${where}`
          }
        } else {
          try {
            preview = await migrations.pretend(ctx, input.source)
          } catch (e) {
            return `error: the SQL preview failed: ${e instanceof Error ? e.message : String(e)}`
          }
        }
        const { previous, replacesFile, supersedes } = migrationLedger.propose(run.conversationId, {
          id: toolCallId,
          name: input.name,
          source: input.source
        })
        // A pending proposal of the same name is answered: this one replaces it
        if (supersedes) run.requests.withdraw(supersedes, SUPERSEDED_TEXT)
        const outcome = await run.requests.request({
          id: toolCallId,
          conversationId: run.conversationId,
          kind: 'migration',
          toolName: 'propose_migration',
          input: { name: input.name, description: input.description },
          canAlwaysAllow: false,
          description: input.description,
          projectPath: run.projectPath ?? projectPath,
          migration: {
            description: input.description,
            name: input.name,
            source: input.source,
            previous,
            replacesFile,
            sql: preview.sql,
            previewMs: preview.ms,
            previewNote: preview.note,
            production: env.assessment.production ? env.assessment.reasons : null,
            target: ctx.ssh ? 'ssh' : 'local',
            driver: preview.driver,
            held: preview.held,
            context: ctx,
            breakGlass: !!env.assessment.production && glass
          }
        })
        if (outcome.type === 'migration') {
          const a = outcome.answer
          migrationLedger.settle(
            run.conversationId,
            toolCallId,
            a.outcome === 'migrated' ? 'migrated' : 'written',
            a.path
          )
          return migrationAnswerText(a)
        }
        if (outcome.type === 'cancelled' && outcome.reason === SUPERSEDED_TEXT)
          return SUPERSEDED_TEXT
        migrationLedger.settle(run.conversationId, toolCallId, 'denied', null)
        outcomes?.denied?.add(toolCallId)
        return outcome.type === 'deny' ? (outcome.message ?? DECLINED_TEXT) : CANCELLED_TEXT
      }
    }
  }
  return tools
}

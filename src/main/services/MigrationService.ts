import { readFile, writeFile, readdir, mkdir } from 'fs/promises'
import { join } from 'path'
import type {
  DbToolContext,
  MigrationRunResult,
  PretendResult,
  SshSettings
} from '../../shared/types'
import type { EnvironmentAssessment } from '../../shared/environment'
import {
  pretendSql,
  doesMoreThanSchema,
  migrationFileName,
  MIGRATION_PATH
} from '../../shared/migration'
import { databaseService } from './DatabaseService'

export interface MigrationDeps {
  /** A closure body through the runner in result mode; what it returned */
  run(projectPath: string, code: string, ssh?: SshSettings): Promise<unknown>
  environment(
    ctx: DbToolContext
  ): Promise<{ assessment: EnvironmentAssessment; allowWrites: boolean }>
  forgetTables(ctx: DbToolContext): void
}

export const NO_TABLE_NOTE =
  'no migrations table yet; the preview was skipped because Laravel would create the table'
export const MORE_THAN_SCHEMA_NOTE =
  'this migration does more than change the schema; the preview shows only the schema SQL'

const firstLine = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '') ?? ''
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * The PHP that starts every migration call: the payload, and the connection the drawer uses
 * (`--database`). A database override gets its own temporary connection, as the drawer's reads do.
 */
function preamble(ctx: DbToolContext, extra: Record<string, unknown>): string {
  const b64 = Buffer.from(
    JSON.stringify({ connection: ctx.connection ?? null, database: ctx.database ?? null, ...extra })
  ).toString('base64')
  return `
    $__t = json_decode(base64_decode('${b64}'), true);
    $__conn = $__t['connection'] ? preg_replace('/[^a-zA-Z0-9_]/', '', $__t['connection']) : config('database.default');
    if ($__t['database']) {
      config(['database.connections._temp_migrate' => array_merge(config('database.connections.' . $__conn), ['database' => $__t['database']])]);
      DB::purge('_temp_migrate');
      $__conn = '_temp_migrate';
    }
  `
}

export class MigrationService {
  constructor(private deps: MigrationDeps) {}

  async pretend(ctx: DbToolContext, source: string): Promise<PretendResult> {
    const code = `
      ${preamble(ctx, { source })}
      $driver = DB::connection($__conn)->getDriverName();
      $repo = app('migration.repository');
      $repo->setSource($__conn);
      if (! $repo->repositoryExists()) { return ['skipped' => true, 'driver' => $driver]; }
      $rel = 'storage/framework/laradebug_pretend_' . bin2hex(random_bytes(6)) . '.php';
      file_put_contents(base_path($rel), $__t['source']);
      $start = microtime(true);
      try {
        $code = \\Illuminate\\Support\\Facades\\Artisan::call('migrate', ['--pretend' => true, '--path' => $rel, '--database' => $__conn]);
        $output = \\Illuminate\\Support\\Facades\\Artisan::output();
      } finally {
        @unlink(base_path($rel));
      }
      return ['code' => $code, 'output' => $output, 'ms' => round((microtime(true) - $start) * 1000, 1), 'driver' => $driver];
    `
    const r = (await this.deps.run(ctx.projectPath, code, ctx.ssh)) as {
      skipped?: boolean
      code?: number
      output?: string
      ms?: number
      driver?: string
    }
    const driver = r?.driver ?? null
    if (r?.skipped) return { sql: [], output: '', ms: 0, note: NO_TABLE_NOTE, driver }
    const output = r?.output ?? ''
    if (r?.code !== 0) throw new Error(firstLine(output) || 'migrate --pretend failed')
    return {
      sql: pretendSql(output),
      output,
      ms: Number(r.ms ?? 0),
      note: doesMoreThanSchema(source) ? MORE_THAN_SCHEMA_NOTE : null,
      driver
    }
  }

  /** The file names in database/migrations; none when the folder is missing */
  async existing(projectPath: string): Promise<string[]> {
    try {
      return (await readdir(join(projectPath, 'database', 'migrations'))).sort()
    } catch {
      return []
    }
  }

  /**
   * A new file never replaces one (`wx`). `replaces` is the one file the caller may overwrite —
   * the file the replaced proposal wrote, granted by the ledger before this is called.
   */
  async write(
    projectPath: string,
    name: string,
    source: string,
    replaces: string | null
  ): Promise<string> {
    if (replaces !== null) {
      if (!MIGRATION_PATH.test(replaces)) throw new Error(`${replaces} is not a migration file`)
      await writeFile(join(projectPath, replaces), source, { flag: 'w' })
      return replaces
    }
    const dir = join(projectPath, 'database', 'migrations')
    await mkdir(dir, { recursive: true })
    const file = migrationFileName(name, new Date(), await this.existing(projectPath))
    await writeFile(join(dir, file), source, { flag: 'wx' })
    return `database/migrations/${file}`
  }

  async migrate(ctx: DbToolContext, path: string, previewed: string): Promise<MigrationRunResult> {
    const refused = await this.refusal(ctx, path)
    if (refused) return { status: 'refused', reason: refused }
    // Never run SQL the user has not seen: a file edited since the preview is previewed again
    const disk = await readFile(join(ctx.projectPath, path), 'utf8')
    if (disk !== previewed) {
      const p = await this.pretend(ctx, disk)
      return { status: 'changed', source: disk, sql: p.sql, previewNote: p.note }
    }
    return this.artisan(ctx, 'migrate', path, 'migrated')
  }

  async rollback(ctx: DbToolContext, path: string): Promise<MigrationRunResult> {
    const refused = await this.refusal(ctx, path)
    if (refused) return { status: 'refused', reason: refused }
    return this.artisan(ctx, 'migrate:rollback', path, 'rolledBack')
  }

  private async refusal(ctx: DbToolContext, path: string): Promise<string | null> {
    if (!MIGRATION_PATH.test(path)) return `${path} is not a migration file`
    if (ctx.ssh) return 'migrations run only on the local project; this target is SSH'
    const env = await this.deps.environment(ctx)
    if (env.assessment.production) {
      return `this database counts as production (${env.assessment.reasons.join('; ')}); migrations run through the deploy`
    }
    return null
  }

  private async artisan(
    ctx: DbToolContext,
    command: 'migrate' | 'migrate:rollback',
    path: string,
    done: 'migrated' | 'rolledBack'
  ): Promise<MigrationRunResult> {
    // No --force: Laravel itself still refuses to run on an APP_ENV of production
    const code = `
      ${preamble(ctx, { path })}
      $start = microtime(true);
      $code = \\Illuminate\\Support\\Facades\\Artisan::call('${command}', ['--path' => $__t['path'], '--database' => $__conn]);
      return ['code' => $code, 'output' => \\Illuminate\\Support\\Facades\\Artisan::output(), 'ms' => round((microtime(true) - $start) * 1000, 1)];
    `
    try {
      const r = (await this.deps.run(ctx.projectPath, code, ctx.ssh)) as {
        code?: number
        output?: string
        ms?: number
      }
      const output = r?.output ?? ''
      if (r?.code !== 0)
        return { status: 'failed', error: firstLine(output) || `${command} failed`, output }
      return { status: done, ms: Number(r.ms ?? 0), output }
    } catch (e) {
      return { status: 'failed', error: message(e), output: '' }
    } finally {
      this.deps.forgetTables(ctx)
    }
  }
}

export const migrationService = new MigrationService({
  run: (projectPath, code, ssh) => databaseService.runResult(projectPath, code, ssh),
  environment: (ctx) => databaseService.assess(ctx),
  forgetTables: (ctx) => databaseService.forgetTables(ctx)
})

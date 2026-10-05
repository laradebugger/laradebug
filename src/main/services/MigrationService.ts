import { readFile, writeFile, readdir, mkdir } from 'fs/promises'
import { join } from 'path'
import { createHash } from 'crypto'
import type {
  BreakGlassEntry,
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
import { breakGlassService } from './breakGlass'

export interface MigrationDeps {
  /** A closure body through the runner in result mode; what it returned */
  run(projectPath: string, code: string, ssh?: SshSettings): Promise<unknown>
  environment(
    ctx: DbToolContext
  ): Promise<{ assessment: EnvironmentAssessment; allowWrites: boolean }>
  forgetTables(ctx: DbToolContext): void
  /** Break glass: production is allowed (with --force), and what runs is logged */
  breakGlass: {
    active(projectPath: string): boolean
    record(e: Omit<BreakGlassEntry, 'at'>): Promise<void>
  }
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

/**
 * PHP: why a migration's source is more than Schema calls on literal values, or null. Parsed, never
 * run: only a file this passes is previewed without the user asking, since previewing requires the
 * file and runs up(). One migration class with up() and down() only; up() holds only
 * Schema::x(literal…, function ($t) { $t->a(literal…)->b(…); }) statements; Schema is the facade.
 */
const PLAIN_CHECK = `
  $__plain = function ($source) {
    if (!class_exists(\\PhpParser\\ParserFactory::class)) { return 'the PHP parser is not available'; }
    $f = new \\PhpParser\\ParserFactory();
    $parser = method_exists($f, 'createForHostVersion') ? $f->createForHostVersion() : $f->create(\\PhpParser\\ParserFactory::PREFER_PHP7);
    try { $stmts = $parser->parse($source); } catch (\\Throwable $e) { return 'it does not parse: ' . $e->getMessage(); }
    $is = function ($node, $names) { foreach ($names as $n) { if ($node instanceof $n) { return true; } } return false; };
    $literal = function ($e) use (&$literal, $is) {
      if ($is($e, ['PhpParser\\\\Node\\\\Scalar\\\\String_', 'PhpParser\\\\Node\\\\Scalar\\\\LNumber', 'PhpParser\\\\Node\\\\Scalar\\\\DNumber', 'PhpParser\\\\Node\\\\Scalar\\\\Int_', 'PhpParser\\\\Node\\\\Scalar\\\\Float_'])) { return true; }
      if ($e instanceof \\PhpParser\\Node\\Expr\\ConstFetch) { return in_array(strtolower($e->name->toString()), ['true', 'false', 'null'], true); }
      if ($e instanceof \\PhpParser\\Node\\Expr\\UnaryMinus) { return $literal($e->expr); }
      if ($e instanceof \\PhpParser\\Node\\Expr\\Array_) {
        foreach ($e->items as $item) {
          if ($item === null || $item->byRef || !empty($item->unpack)) { return false; }
          if ($item->key !== null && !$literal($item->key)) { return false; }
          if (!$literal($item->value)) { return false; }
        }
        return true;
      }
      return false;
    };
    $class = null;
    foreach ($stmts as $s) {
      if ($s instanceof \\PhpParser\\Node\\Stmt\\Use_) {
        foreach ($s->uses as $u) {
          $alias = $u->alias ? $u->alias->toString() : $u->name->getLast();
          if (strtolower($alias) === 'schema' && strtolower($u->name->toString()) !== 'illuminate\\\\support\\\\facades\\\\schema') { return 'Schema is not the Laravel facade'; }
        }
        continue;
      }
      if ($s instanceof \\PhpParser\\Node\\Stmt\\Declare_ || $s instanceof \\PhpParser\\Node\\Stmt\\Nop) { continue; }
      if ($class === null && $s instanceof \\PhpParser\\Node\\Stmt\\Return_ && $s->expr instanceof \\PhpParser\\Node\\Expr\\New_ && $s->expr->class instanceof \\PhpParser\\Node\\Stmt\\Class_ && !$s->expr->args) { $class = $s->expr->class; continue; }
      if ($class === null && $s instanceof \\PhpParser\\Node\\Stmt\\Class_) { $class = $s; continue; }
      return 'it runs code outside the migration class';
    }
    if ($class === null) { return 'there is no migration class'; }
    $up = null;
    foreach ($class->stmts as $m) {
      if ($m instanceof \\PhpParser\\Node\\Stmt\\Nop) { continue; }
      if (!($m instanceof \\PhpParser\\Node\\Stmt\\ClassMethod)) { return 'the class holds more than up() and down()'; }
      $n = strtolower($m->name->toString());
      if ($n === 'up') { $up = $m; } elseif ($n !== 'down') { return 'the class holds more than up() and down()'; }
    }
    if ($up === null || $up->stmts === null) { return 'there is no up()'; }
    $more = 'up() does more than Schema calls on literal values';
    foreach ($up->stmts as $st) {
      if ($st instanceof \\PhpParser\\Node\\Stmt\\Nop) { continue; }
      if (!($st instanceof \\PhpParser\\Node\\Stmt\\Expression) || !($st->expr instanceof \\PhpParser\\Node\\Expr\\StaticCall)) { return $more; }
      $c = $st->expr;
      if (!($c->class instanceof \\PhpParser\\Node\\Name) || !($c->name instanceof \\PhpParser\\Node\\Identifier)) { return $more; }
      if (!in_array(strtolower($c->class->toString()), ['schema', 'illuminate\\\\support\\\\facades\\\\schema'], true)) { return $more; }
      foreach ($c->args as $a) {
        if (!($a instanceof \\PhpParser\\Node\\Arg) || $a->unpack || $a->byRef) { return $more; }
        $v = $a->value;
        if ($literal($v)) { continue; }
        if (!($v instanceof \\PhpParser\\Node\\Expr\\Closure) || $v->uses || !$v->params) { return $more; }
        $p = $v->params[0]->var;
        if (!($p instanceof \\PhpParser\\Node\\Expr\\Variable) || !is_string($p->name)) { return $more; }
        foreach ($v->stmts as $b) {
          if ($b instanceof \\PhpParser\\Node\\Stmt\\Nop) { continue; }
          if (!($b instanceof \\PhpParser\\Node\\Stmt\\Expression)) { return $more; }
          $e = $b->expr;
          while ($e instanceof \\PhpParser\\Node\\Expr\\MethodCall) {
            if (!($e->name instanceof \\PhpParser\\Node\\Identifier)) { return $more; }
            foreach ($e->args as $x) {
              if (!($x instanceof \\PhpParser\\Node\\Arg) || $x->unpack || $x->byRef || !$literal($x->value)) { return $more; }
            }
            $e = $e->var;
          }
          if (!($e instanceof \\PhpParser\\Node\\Expr\\Variable) || $e->name !== $p->name) { return $more; }
        }
      }
    }
    return null;
  };
`

export class MigrationService {
  constructor(private deps: MigrationDeps) {}

  // The sources this service previewed, per project: Migrate runs only one of these
  private previewed = new Set<string>()
  private key(projectPath: string, source: string): string {
    return `${projectPath}\0${createHash('sha256').update(source).digest('hex')}`
  }

  /**
   * migrate --pretend on the source (with --force: Laravel asks for confirmation on an APP_ENV of
   * production even when pretending; callers have passed the production gate). Previewing requires
   * the file, so it runs up(): unless the user
   * asked (`approved`), a file that is more than Schema calls on literal values is held, not run.
   */
  async pretend(ctx: DbToolContext, source: string, approved = false): Promise<PretendResult> {
    const hold = approved
      ? ''
      : `${PLAIN_CHECK}
      $__why = $__plain($__t['source']);
      if ($__why !== null) { return ['held' => $__why, 'driver' => $driver]; }`
    const code = `
      ${preamble(ctx, { source })}
      $driver = DB::connection($__conn)->getDriverName();
      $repo = app('migration.repository');
      $repo->setSource($__conn);
      if (! $repo->repositoryExists()) { return ['skipped' => true, 'driver' => $driver]; }
      ${hold}
      $rel = 'storage/framework/laradebug_pretend_' . bin2hex(random_bytes(6)) . '.php';
      file_put_contents(base_path($rel), $__t['source']);
      $start = microtime(true);
      try {
        $code = \\Illuminate\\Support\\Facades\\Artisan::call('migrate', ['--pretend' => true, '--path' => $rel, '--database' => $__conn, '--force' => true]);
        $output = \\Illuminate\\Support\\Facades\\Artisan::output();
      } finally {
        @unlink(base_path($rel));
      }
      return ['code' => $code, 'output' => $output, 'ms' => round((microtime(true) - $start) * 1000, 1), 'driver' => $driver];
    `
    const r = (await this.deps.run(ctx.projectPath, code, ctx.ssh)) as {
      skipped?: boolean
      held?: string
      code?: number
      output?: string
      ms?: number
      driver?: string
    }
    const driver = r?.driver ?? null
    if (r?.held) return { sql: [], output: '', ms: 0, note: null, driver, held: r.held }
    if (r?.skipped) return { sql: [], output: '', ms: 0, note: NO_TABLE_NOTE, driver, held: null }
    const output = r?.output ?? ''
    if (r?.code !== 0) throw new Error(firstLine(output) || 'migrate --pretend failed')
    this.previewed.add(this.key(ctx.projectPath, source))
    return {
      sql: pretendSql(output),
      output,
      ms: Number(r.ms ?? 0),
      note: doesMoreThanSchema(source) ? MORE_THAN_SCHEMA_NOTE : null,
      driver,
      held: null
    }
  }

  /** The user's Preview SQL: runs the preview whatever the file holds, never on production or SSH */
  async preview(ctx: DbToolContext, source: string): Promise<PretendResult> {
    const refused = await this.gate(ctx)
    if (refused) throw new Error(refused)
    return this.pretend(ctx, source, true)
  }

  /** Whether the migration repository lists this file as run */
  async hasRun(ctx: DbToolContext, path: string): Promise<boolean> {
    const code = `
      ${preamble(ctx, { path })}
      $repo = app('migration.repository');
      $repo->setSource($__conn);
      if (! $repo->repositoryExists()) { return ['ran' => false]; }
      return ['ran' => in_array(basename($__t['path'], '.php'), $repo->getRan(), true)];
    `
    const r = (await this.deps.run(ctx.projectPath, code, ctx.ssh)) as { ran?: boolean }
    return r?.ran === true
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

  /**
   * Before a revision overwrites the file its earlier proposal wrote: the file must still hold what
   * was written (no edits lost) and must not have run (a migrated file is never edited)
   */
  async replaceRefusal(ctx: DbToolContext, path: string, written: string): Promise<string | null> {
    if (!MIGRATION_PATH.test(path)) return `${path} is not a migration file`
    let disk: string
    try {
      disk = await readFile(join(ctx.projectPath, path), 'utf8')
    } catch {
      return `${path} is gone; write it as a new file`
    }
    if (disk !== written) return `${path} was edited since it was written; open it in the editor`
    if (await this.hasRun(ctx, path)) return `${path} has run; propose a follow-up migration`
    return null
  }

  async migrate(ctx: DbToolContext, path: string, previewed: string): Promise<MigrationRunResult> {
    const refused = (await this.refusal(ctx, path)) ?? null
    if (refused) return { status: 'refused', reason: refused }
    try {
      // Never run SQL the user has not seen: a file edited since the card showed it, or one this
      // service never previewed, is previewed now (Migrate is the user's approval) and shown first
      const disk = await readFile(join(ctx.projectPath, path), 'utf8')
      if (disk !== previewed || !this.previewed.has(this.key(ctx.projectPath, disk))) {
        const p = await this.pretend(ctx, disk, true)
        return { status: 'changed', source: disk, sql: p.sql, previewNote: p.note, held: p.held }
      }
    } catch (e) {
      return { status: 'failed', error: message(e), output: '' }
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
    return this.gate(ctx)
  }

  /** Production (any reason) and SSH targets: nothing of the migration runs there */
  private async gate(ctx: DbToolContext): Promise<string | null> {
    if (ctx.ssh) return 'migrations run only on the local project; this target is SSH'
    const env = await this.deps.environment(ctx)
    if (env.assessment.production && !this.deps.breakGlass.active(ctx.projectPath)) {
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
    // In break glass Laravel's own production prompt is answered with --force, and the run logged
    const glass = this.deps.breakGlass.active(ctx.projectPath)
    const result = await this.artisanRun(ctx, command, path, done, glass)
    if (glass) {
      void this.deps.breakGlass.record({
        project: ctx.projectPath,
        kind: done === 'migrated' ? 'migrate' : 'rollback',
        path,
        connection: ctx.connection ?? null,
        database: ctx.database ?? null,
        ok: result.status === done,
        error: result.status === 'failed' ? result.error : null,
        ms: result.status === done ? result.ms : undefined
      })
    }
    return result
  }

  private async artisanRun(
    ctx: DbToolContext,
    command: 'migrate' | 'migrate:rollback',
    path: string,
    done: 'migrated' | 'rolledBack',
    force: boolean
  ): Promise<MigrationRunResult> {
    // Without break glass no --force: Laravel itself refuses an APP_ENV of production. The repository
    // says what happened: rollback --path exits 0 when the file is not in the last batch
    const code = `
      ${preamble(ctx, { path })}
      $repo = app('migration.repository');
      $repo->setSource($__conn);
      $name = basename($__t['path'], '.php');
      $before = $repo->repositoryExists() && in_array($name, $repo->getRan(), true);
      $start = microtime(true);
      $code = \\Illuminate\\Support\\Facades\\Artisan::call('${command}', ['--path' => $__t['path'], '--database' => $__conn, '--force' => ${force ? 'true' : 'false'}]);
      $output = \\Illuminate\\Support\\Facades\\Artisan::output();
      $ran = $repo->repositoryExists() && in_array($name, $repo->getRan(), true);
      return ['code' => $code, 'output' => $output, 'ms' => round((microtime(true) - $start) * 1000, 1), 'before' => $before, 'ran' => $ran];
    `
    try {
      const r = (await this.deps.run(ctx.projectPath, code, ctx.ssh)) as {
        code?: number
        output?: string
        ms?: number
        before?: boolean
        ran?: boolean
      }
      const output = r?.output ?? ''
      if (r?.code !== 0)
        return { status: 'failed', error: firstLine(output) || `${command} failed`, output }
      if (done === 'migrated' && r.before === true) {
        return { status: 'failed', error: 'it already ran; nothing was migrated', output }
      }
      if (done === 'rolledBack' && r.before === false) {
        return { status: 'failed', error: 'it has not run; nothing to roll back', output }
      }
      if (done === 'migrated' && r.ran !== true) {
        return {
          status: 'failed',
          error: `it did not run: ${firstLine(output) || 'nothing to migrate'}`,
          output
        }
      }
      if (done === 'rolledBack' && r.ran !== false) {
        return {
          status: 'failed',
          error: 'not rolled back: it is not in the last batch; roll it back from the terminal',
          output
        }
      }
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
  forgetTables: (ctx) => databaseService.forgetTables(ctx),
  breakGlass: {
    active: (projectPath) => breakGlassService.active(projectPath) !== null,
    record: (e) => breakGlassService.record(e)
  }
})

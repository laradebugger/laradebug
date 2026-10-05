import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { MigrationService, NO_TABLE_NOTE, MORE_THAN_SCHEMA_NOTE } from '../MigrationService'

vi.mock('../SettingsService', () => ({ settingsService: { get: vi.fn(() => null) } }))
vi.mock('../ProjectService', () => ({ projectService: { getProjectByPath: vi.fn(() => null) } }))

const SOURCE = `<?php
use Illuminate\\Database\\Migrations\\Migration;
return new class extends Migration {
    public function up(): void { Schema::table('users', function ($t) { $t->string('x')->nullable(); }); }
    public function down(): void { Schema::table('users', function ($t) { $t->dropColumn('x'); }); }
};
`
const local = { assessment: { name: 'local', production: false, reasons: [] }, allowWrites: false }
/** The JSON the PHP carries as base64 */
const payload = (code: string) => {
  const m = /base64_decode\('([A-Za-z0-9+/=]+)'\)/.exec(code)
  return m ? JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')) : null
}

describe('MigrationService', () => {
  let dir: string
  let run: ReturnType<typeof vi.fn>
  let environment: ReturnType<typeof vi.fn>
  let forgetTables: ReturnType<typeof vi.fn>
  let service: MigrationService
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ld-mig-'))
    mkdirSync(join(dir, 'database', 'migrations'), { recursive: true })
    run = vi.fn()
    environment = vi.fn(async () => local)
    forgetTables = vi.fn()
    service = new MigrationService({
      run,
      environment,
      forgetTables,
      breakGlass: { active: vi.fn(() => false), record: vi.fn(async () => {}) }
    } as never)
  })

  const PATH = 'database/migrations/2026_10_05_101500_add_x.php'
  const previewOk = {
    code: 0,
    output: '  ⇂ alter table "users" add column "x" varchar\n',
    ms: 4,
    driver: 'sqlite'
  }

  it('previews through --pretend with the source as base64, after the plain-schema check', async () => {
    run.mockResolvedValueOnce(previewOk)
    const ctx = { projectPath: dir, connection: 'sqlite' }
    const r = await service.pretend(ctx, SOURCE)
    expect(r).toEqual({
      sql: ['alter table "users" add column "x" varchar'],
      output: previewOk.output,
      ms: 4,
      note: null,
      driver: 'sqlite',
      held: null
    })
    const code = run.mock.calls[0][1] as string
    expect(code).not.toContain("Schema::table('users'")
    expect(payload(code)).toMatchObject({ source: SOURCE, connection: 'sqlite', database: null })
    expect(code).toContain("'--pretend' => true")
    expect(code).toContain('repositoryExists()')
    expect(code).toContain('@unlink(')
    // the check runs before the file is written, and so before Laravel requires it
    expect(code.indexOf('$__why = $__plain(')).toBeGreaterThan(-1)
    expect(code.indexOf('$__why = $__plain(')).toBeLessThan(code.indexOf('file_put_contents('))
  })

  it('passes --force to the preview, which Laravel asks for on an APP_ENV of production even when pretending', async () => {
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE)
    expect(run.mock.calls[0][1]).toContain("'--pretend' => true")
    expect(run.mock.calls[0][1]).toMatch(/'--pretend' => true[^\]]*'--force' => true/)
  })

  it('holds the preview when the migration runs more than Schema calls, unless the user asked for it', async () => {
    run.mockResolvedValueOnce({
      held: 'up() does more than Schema calls on literal values',
      driver: 'mysql'
    })
    expect(await service.pretend({ projectPath: dir }, SOURCE)).toEqual({
      sql: [],
      output: '',
      ms: 0,
      note: null,
      driver: 'mysql',
      held: 'up() does more than Schema calls on literal values'
    })
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE, true)
    expect(run.mock.calls[1][1]).not.toContain('$__plain(')
  })

  it('previews on request, but never on production or SSH', async () => {
    run.mockResolvedValueOnce(previewOk)
    expect((await service.preview({ projectPath: dir }, SOURCE)).sql).toHaveLength(1)
    expect(run.mock.calls[0][1]).not.toContain('$__plain(')
    await expect(
      service.preview({ projectPath: dir, ssh: { host: 'h' } as never }, SOURCE)
    ).rejects.toThrow(/SSH/)
    environment.mockResolvedValue({
      assessment: { name: 'production', production: true, reasons: ['APP_ENV is production'] },
      allowWrites: false
    })
    await expect(service.preview({ projectPath: dir }, SOURCE)).rejects.toThrow(/production/)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('uses paths relative to the base path', async () => {
    run.mockResolvedValue({ code: 0, output: '', ms: 1, driver: 'mysql', ran: true })
    await service.pretend({ projectPath: dir }, SOURCE)
    expect(run.mock.calls[0][1]).toContain("$rel = 'storage/framework/laradebug_pretend_'")
    writeFileSync(join(dir, PATH), SOURCE)
    await service.migrate({ projectPath: dir }, PATH, SOURCE)
    run.mockResolvedValue({ code: 0, output: '', ms: 1, ran: false })
    await service.rollback({ projectPath: dir }, PATH)
    for (const call of run.mock.calls.slice(1)) {
      expect(payload(call[1]).path).toBe(PATH)
      expect(call[1]).not.toContain(dir)
    }
  })

  it('skips the preview when there is no migrations table, and notes a migration that does more than schema', async () => {
    run.mockResolvedValueOnce({ skipped: true, driver: 'mysql' })
    expect(await service.pretend({ projectPath: dir }, SOURCE)).toMatchObject({
      sql: [],
      note: NO_TABLE_NOTE,
      held: null
    })
    run.mockResolvedValueOnce({
      code: 0,
      output: '⇂ update users set a = 1',
      ms: 2,
      driver: 'mysql'
    })
    const more = SOURCE.replace(
      "Schema::table('users'",
      "DB::table('users')->update(['a' => 1]); Schema::table('users'"
    )
    expect((await service.pretend({ projectPath: dir }, more, true)).note).toBe(
      MORE_THAN_SCHEMA_NOTE
    )
  })

  it('throws when --pretend fails, with its first line', async () => {
    run.mockResolvedValueOnce({
      code: 1,
      output: '\n  ERROR  Class "Blueprint" not found.\n',
      ms: 2,
      driver: 'mysql'
    })
    await expect(service.pretend({ projectPath: dir }, SOURCE)).rejects.toThrow(
      'ERROR  Class "Blueprint" not found.'
    )
  })

  it('writes a new file with a timestamp, and write refuses an existing file', async () => {
    const path = await service.write(dir, 'add_x', SOURCE, null)
    expect(path).toMatch(/^database\/migrations\/\d{4}_\d{2}_\d{2}_\d{6}_add_x\.php$/)
    expect(readFileSync(join(dir, path), 'utf8')).toBe(SOURCE)
    // the replace the ledger granted: the same file, in place
    expect(await service.write(dir, 'add_x', SOURCE + '//', path)).toBe(path)
    expect(readFileSync(join(dir, path), 'utf8')).toBe(SOURCE + '//')
    expect(readdirSync(join(dir, 'database', 'migrations'))).toHaveLength(1)
    await expect(service.write(dir, 'add_x', SOURCE, '../../.env')).rejects.toThrow(
      /not a migration/
    )
  })

  it('migrates a file it previewed, checks the repository, drops the table cache, and reports the time', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    const ctx = { projectPath: dir }
    run.mockResolvedValueOnce(previewOk)
    await service.pretend(ctx, SOURCE)
    run.mockResolvedValueOnce({ code: 0, output: 'DONE', ms: 12, ran: true })
    expect(await service.migrate(ctx, PATH, SOURCE)).toEqual({
      status: 'migrated',
      ms: 12,
      output: 'DONE'
    })
    const code = run.mock.calls[1][1] as string
    expect(code).toContain("Artisan::call('migrate'")
    expect(code).toContain('getRan()')
    expect(code).toContain("'--force' => false")
    expect(forgetTables).toHaveBeenCalledWith(ctx)
  })

  it('never migrates a file it did not preview: Migrate previews it first and returns changed', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce(previewOk)
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toEqual({
      status: 'changed',
      source: SOURCE,
      sql: ['alter table "users" add column "x" varchar'],
      previewNote: null,
      held: null
    })
    // Migrate is the user's approval: the preview runs without the plain-schema hold
    expect(run.mock.calls[0][1]).not.toContain('$__plain(')
    run.mockResolvedValueOnce({ code: 0, output: '', ms: 3, ran: true })
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toMatchObject({
      status: 'migrated'
    })
  })

  it('migrate returns changed when the file on disk differs from what the card previewed', async () => {
    const edited = SOURCE.replace("'x'", "'y'")
    writeFileSync(join(dir, PATH), edited)
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE)
    run.mockResolvedValueOnce({
      code: 0,
      output: '⇂ alter table users add y',
      ms: 3,
      driver: 'mysql'
    })
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toEqual({
      status: 'changed',
      source: edited,
      sql: ['alter table users add y'],
      previewNote: null,
      held: null
    })
    expect(run).toHaveBeenCalledTimes(2) // the two previews, no migrate
  })

  it('fails closed when the re-preview throws or the file is gone', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockRejectedValueOnce(new Error('PHP Parse error: syntax error'))
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toEqual({
      status: 'failed',
      error: 'PHP Parse error: syntax error',
      output: ''
    })
    expect(
      await service.migrate(
        { projectPath: dir },
        'database/migrations/2026_10_05_101500_gone.php',
        SOURCE
      )
    ).toMatchObject({ status: 'failed' })
  })

  it('refuses on production for any reason and on SSH', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    environment.mockResolvedValue({
      assessment: { name: 'production', production: true, reasons: ['the database is shop_prod'] },
      allowWrites: true
    })
    const m = await service.migrate({ projectPath: dir }, PATH, SOURCE)
    expect(m).toMatchObject({ status: 'refused' })
    expect((m as { reason: string }).reason).toContain('the database is shop_prod')
    expect(await service.rollback({ projectPath: dir }, PATH)).toMatchObject({ status: 'refused' })
    environment.mockResolvedValue(local)
    const ssh = { projectPath: dir, ssh: { host: 'h' } as never }
    expect(await service.migrate(ssh, PATH, SOURCE)).toMatchObject({ status: 'refused' })
    expect(run).not.toHaveBeenCalled()
  })

  it('reports a failed migrate with its output, and a path outside database/migrations is refused', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE)
    run.mockRejectedValueOnce(new Error('SQLSTATE[42S21]: Duplicate column'))
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toEqual({
      status: 'failed',
      error: 'SQLSTATE[42S21]: Duplicate column',
      output: ''
    })
    expect(forgetTables).toHaveBeenCalled()
    expect(await service.migrate({ projectPath: dir }, '../.env', SOURCE)).toMatchObject({
      status: 'refused'
    })
  })

  it('reports Migrate that ran nothing and Roll back that rolled back nothing as failed', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE)
    run.mockResolvedValueOnce({ code: 0, output: 'Nothing to migrate.', ms: 1, ran: false })
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/did not run/)
    })
    run.mockResolvedValueOnce({ code: 0, output: 'Migration not found', ms: 1, ran: true })
    expect(await service.rollback({ projectPath: dir }, PATH)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/last batch/)
    })
  })

  it('says so when the file had already run, or had not run, instead of claiming it', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce(previewOk)
    await service.pretend({ projectPath: dir }, SOURCE)
    run.mockResolvedValueOnce({
      code: 0,
      output: 'Nothing to migrate.',
      ms: 1,
      before: true,
      ran: true
    })
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/already ran/)
    })
    run.mockResolvedValueOnce({
      code: 0,
      output: 'Nothing to rollback.',
      ms: 1,
      before: false,
      ran: false
    })
    expect(await service.rollback({ projectPath: dir }, PATH)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/has not run/)
    })
  })

  it('rolls back that one file', async () => {
    run.mockResolvedValueOnce({ code: 0, output: 'Rolling back', ms: 5, ran: false })
    expect(await service.rollback({ projectPath: dir }, PATH)).toEqual({
      status: 'rolledBack',
      ms: 5,
      output: 'Rolling back'
    })
    expect(run.mock.calls[0][1]).toContain("Artisan::call('migrate:rollback'")
  })

  it('refuses to replace a file that was edited, is gone, or has run', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce({ ran: false })
    expect(await service.replaceRefusal({ projectPath: dir }, PATH, SOURCE)).toBeNull()
    writeFileSync(join(dir, PATH), SOURCE + '// edited')
    expect(await service.replaceRefusal({ projectPath: dir }, PATH, SOURCE)).toMatch(/edited/)
    writeFileSync(join(dir, PATH), SOURCE)
    run.mockResolvedValueOnce({ ran: true })
    expect(await service.replaceRefusal({ projectPath: dir }, PATH, SOURCE)).toMatch(/has run/)
    expect(
      await service.replaceRefusal(
        { projectPath: dir },
        'database/migrations/2026_10_05_101500_gone.php',
        SOURCE
      )
    ).toMatch(/gone/)
    expect(await service.replaceRefusal({ projectPath: dir }, '../.env', SOURCE)).toMatch(
      /not a migration/
    )
  })

  it('in break glass: migrates on production with --force and logs it; SSH stays refused', async () => {
    writeFileSync(join(dir, PATH), SOURCE)
    const deps = (
      service as unknown as {
        deps: { breakGlass: { active: ReturnType<typeof vi.fn>; record: ReturnType<typeof vi.fn> } }
      }
    ).deps
    deps.breakGlass.active.mockReturnValue(true)
    environment.mockResolvedValue({
      assessment: { name: 'production', production: true, reasons: ['APP_ENV is production'] },
      allowWrites: false
    })
    run.mockResolvedValueOnce(previewOk)
    await service.preview({ projectPath: dir }, SOURCE)
    run.mockResolvedValueOnce({ code: 0, output: 'DONE', ms: 9, before: false, ran: true })
    expect(await service.migrate({ projectPath: dir }, PATH, SOURCE)).toMatchObject({
      status: 'migrated'
    })
    expect(run.mock.calls[1][1]).toContain("'--force' => true")
    expect(deps.breakGlass.record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'migrate', path: PATH, ok: true })
    )
    expect(
      await service.migrate({ projectPath: dir, ssh: { host: 'h' } as never }, PATH, SOURCE)
    ).toMatchObject({
      status: 'refused'
    })
  })

  it('tells whether a file has run', async () => {
    run.mockResolvedValueOnce({ ran: true })
    expect(await service.hasRun({ projectPath: dir }, PATH)).toBe(true)
    expect(payload(run.mock.calls[0][1]).path).toBe(PATH)
  })

  it('lists the files in database/migrations, and none when the folder is missing', async () => {
    writeFileSync(join(dir, 'database', 'migrations', '2026_10_05_101500_add_x.php'), SOURCE)
    expect(await service.existing(dir)).toEqual(['2026_10_05_101500_add_x.php'])
    expect(await service.existing(join(dir, 'nope'))).toEqual([])
  })
})

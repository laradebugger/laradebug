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
    service = new MigrationService({ run, environment, forgetTables } as never)
  })

  it('previews through --pretend with the source as base64, never in the PHP', async () => {
    run.mockResolvedValueOnce({
      code: 0,
      output: '  ⇂ alter table "users" add column "x" varchar\n',
      ms: 4,
      driver: 'sqlite'
    })
    const ctx = { projectPath: dir, connection: 'sqlite' }
    const r = await service.pretend(ctx, SOURCE)
    expect(r).toEqual({
      sql: ['alter table "users" add column "x" varchar'],
      output: '  ⇂ alter table "users" add column "x" varchar\n',
      ms: 4,
      note: null,
      driver: 'sqlite'
    })
    const code = run.mock.calls[0][1] as string
    expect(code).not.toContain("Schema::table('users'")
    expect(payload(code)).toMatchObject({ source: SOURCE, connection: 'sqlite', database: null })
    expect(code).toContain("'--pretend' => true")
    expect(code).toContain('repositoryExists()')
    expect(code).toContain('@unlink(')
  })

  it('uses paths relative to the base path', async () => {
    run.mockResolvedValue({ code: 0, output: '', ms: 1, driver: 'mysql' })
    await service.pretend({ projectPath: dir }, SOURCE)
    expect(run.mock.calls[0][1]).toContain("$rel = 'storage/framework/laradebug_pretend_'")
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    writeFileSync(join(dir, path), SOURCE)
    await service.migrate({ projectPath: dir }, path, SOURCE)
    await service.rollback({ projectPath: dir }, path)
    for (const call of run.mock.calls.slice(1)) {
      expect(payload(call[1]).path).toBe(path)
      expect(call[1]).not.toContain(dir)
    }
  })

  it('skips the preview when there is no migrations table, and notes a migration that does more than schema', async () => {
    run.mockResolvedValueOnce({ skipped: true, driver: 'mysql' })
    expect(await service.pretend({ projectPath: dir }, SOURCE)).toMatchObject({
      sql: [],
      note: NO_TABLE_NOTE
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
    expect((await service.pretend({ projectPath: dir }, more)).note).toBe(MORE_THAN_SCHEMA_NOTE)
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

  it('migrates the file it previewed, drops the table cache, and reports the time', async () => {
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    writeFileSync(join(dir, path), SOURCE)
    run.mockResolvedValueOnce({ code: 0, output: 'DONE', ms: 12 })
    const ctx = { projectPath: dir }
    expect(await service.migrate(ctx, path, SOURCE)).toEqual({
      status: 'migrated',
      ms: 12,
      output: 'DONE'
    })
    expect(run.mock.calls[0][1]).toContain("Artisan::call('migrate'")
    expect(run.mock.calls[0][1]).not.toContain('--force')
    expect(forgetTables).toHaveBeenCalledWith(ctx)
  })

  it('migrate returns changed when the file on disk differs from what the card previewed', async () => {
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    const edited = SOURCE.replace("'x'", "'y'")
    writeFileSync(join(dir, path), edited)
    run.mockResolvedValueOnce({
      code: 0,
      output: '⇂ alter table users add y',
      ms: 3,
      driver: 'mysql'
    })
    expect(await service.migrate({ projectPath: dir }, path, SOURCE)).toEqual({
      status: 'changed',
      source: edited,
      sql: ['alter table users add y'],
      previewNote: null
    })
    expect(run).toHaveBeenCalledTimes(1) // the preview only
    expect(run.mock.calls[0][1]).toContain("'--pretend' => true")
  })

  it('refuses on production for any reason and on SSH', async () => {
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    writeFileSync(join(dir, path), SOURCE)
    environment.mockResolvedValue({
      assessment: { name: 'production', production: true, reasons: ['the database is shop_prod'] },
      allowWrites: true
    })
    const m = await service.migrate({ projectPath: dir }, path, SOURCE)
    expect(m).toMatchObject({ status: 'refused' })
    expect((m as { reason: string }).reason).toContain('the database is shop_prod')
    expect(await service.rollback({ projectPath: dir }, path)).toMatchObject({ status: 'refused' })
    environment.mockResolvedValue(local)
    const ssh = { projectPath: dir, ssh: { host: 'h' } as never }
    expect(await service.migrate(ssh, path, SOURCE)).toMatchObject({ status: 'refused' })
    expect(run).not.toHaveBeenCalled()
  })

  it('reports a failed migrate with its output, and a path outside database/migrations is refused', async () => {
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    writeFileSync(join(dir, path), SOURCE)
    run.mockRejectedValueOnce(new Error('SQLSTATE[42S21]: Duplicate column'))
    expect(await service.migrate({ projectPath: dir }, path, SOURCE)).toEqual({
      status: 'failed',
      error: 'SQLSTATE[42S21]: Duplicate column',
      output: ''
    })
    expect(forgetTables).toHaveBeenCalled()
    expect(await service.migrate({ projectPath: dir }, '../.env', SOURCE)).toMatchObject({
      status: 'refused'
    })
  })

  it('rolls back that one file', async () => {
    run.mockResolvedValueOnce({ code: 0, output: 'Rolling back', ms: 5 })
    const path = 'database/migrations/2026_10_05_101500_add_x.php'
    expect(await service.rollback({ projectPath: dir }, path)).toEqual({
      status: 'rolledBack',
      ms: 5,
      output: 'Rolling back'
    })
    expect(run.mock.calls[0][1]).toContain("Artisan::call('migrate:rollback'")
  })

  it('lists the files in database/migrations, and none when the folder is missing', async () => {
    writeFileSync(join(dir, 'database', 'migrations', '2026_10_05_101500_add_x.php'), SOURCE)
    expect(await service.existing(dir)).toEqual(['2026_10_05_101500_add_x.php'])
    expect(await service.existing(join(dir, 'nope'))).toEqual([])
  })
})

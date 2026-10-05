import { describe, it, expect } from 'vitest'
import {
  migrationInputError,
  migrationFileName,
  pretendSql,
  doesMoreThanSchema,
  migrationAnswerText,
  migrationGated,
  MIGRATION_PATH
} from '../migration'

const SOURCE = `<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('last_seen_at')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('last_seen_at');
        });
    }
};
`
const input = {
  description: 'Add last_seen_at to users',
  name: 'add_last_seen_at_to_users',
  source: SOURCE
}

describe('migrationInputError', () => {
  it('accepts a Laravel migration with a snake_case name', () => {
    expect(migrationInputError(input)).toBeNull()
  })
  it('names the rule an input breaks', () => {
    expect(migrationInputError({ ...input, name: 'AddColumn' })).toMatch(/snake_case/)
    expect(migrationInputError({ ...input, name: 'ab' })).toMatch(/snake_case/)
    expect(migrationInputError({ ...input, name: '../evil' })).toMatch(/snake_case/)
    expect(migrationInputError({ ...input, source: 'Schema::table(...)' })).toMatch(/<\?php/)
    expect(migrationInputError({ ...input, source: '<?php echo 1;' })).toMatch(/extends Migration/)
    expect(migrationInputError({ ...input, source: `<?php class X extends Migration {}` })).toMatch(
      /up\(\)/
    )
    expect(migrationInputError({ ...input, source: SOURCE + ' '.repeat(100 * 1024) })).toMatch(
      /100 KB/
    )
    expect(migrationInputError({ ...input, description: '  ' })).toMatch(/description/)
  })
})

describe('migrationFileName', () => {
  it('stamps the local time, a second after the newest existing file when the clock is behind', () => {
    const now = new Date(2026, 9, 5, 10, 15, 0)
    expect(migrationFileName('add_x', now, [])).toBe('2026_10_05_101500_add_x.php')
    expect(migrationFileName('add_x', now, ['2026_10_05_101500_create_y.php', 'README.md'])).toBe(
      '2026_10_05_101501_add_x.php'
    )
    expect(migrationFileName('add_x', now, ['0001_01_01_000000_create_users_table.php'])).toBe(
      '2026_10_05_101500_add_x.php'
    )
  })
})

describe('pretendSql', () => {
  it('reads the statements Laravel 10–12 print under ⇂', () => {
    const output = [
      '',
      '   INFO  Running migrations.  ',
      '',
      '  laradebug_pretend_ab12 .................................................  ',
      '  ⇂ alter table "users" add column "last_seen_at" datetime  ',
      '  ⇂ create index "users_last_seen_at_index" on "users" ("last_seen_at")  ',
      ''
    ].join('\n')
    expect(pretendSql(output)).toEqual([
      'alter table "users" add column "last_seen_at" datetime',
      'create index "users_last_seen_at_index" on "users" ("last_seen_at")'
    ])
  })
  it('reads the older "name: sql" form and drops colour codes', () => {
    expect(
      pretendSql('\u001b[32mlaradebug_pretend_ab12:\u001b[39m alter table users add x int\n')
    ).toEqual(['alter table users add x int'])
  })
  it('returns nothing for output without statements', () => {
    expect(pretendSql('   INFO  Nothing to migrate.  \n')).toEqual([])
  })
})

describe('doesMoreThanSchema', () => {
  it('is false for Schema calls only, true when up() reads data or branches', () => {
    expect(doesMoreThanSchema(SOURCE)).toBe(false)
    expect(
      doesMoreThanSchema(
        SOURCE.replace(
          "Schema::table('users'",
          "DB::table('users')->update(['a' => 1]); Schema::table('users'"
        )
      )
    ).toBe(true)
    expect(
      doesMoreThanSchema(
        SOURCE.replace(
          "Schema::table('users'",
          "if (! Schema::hasColumn('users', 'x')) Schema::table('users'"
        )
      )
    ).toBe(true)
    // down() may do anything: only up() is previewed
    expect(
      doesMoreThanSchema(
        SOURCE.replace("$table->dropColumn('last_seen_at');", "DB::table('x')->delete();")
      )
    ).toBe(false)
  })
})

describe('migrationAnswerText', () => {
  const path = 'database/migrations/2026_10_05_101500_add_x.php'
  it('tells the model what happened to the file', () => {
    expect(migrationAnswerText({ outcome: 'written', path })).toBe(`written ${path}; not run yet`)
    expect(migrationAnswerText({ outcome: 'migrated', path, ms: 12 })).toBe(
      `written ${path} and migrated (12 ms)`
    )
    expect(migrationAnswerText({ outcome: 'editing', path })).toBe(
      `written ${path}; the user is editing it in the editor and runs it themselves`
    )
    const failed = migrationAnswerText({
      outcome: 'migrateFailed',
      path,
      error: 'duplicate column',
      output: Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    })
    expect(failed).toMatch(new RegExp(`^written ${path}; migrating it failed: duplicate column`))
    expect(failed).toContain('line 9')
    expect(failed).not.toContain('line 10')
  })
})

describe('migrationGated and MIGRATION_PATH', () => {
  it('gates production and SSH', () => {
    expect(migrationGated({ production: null, target: 'local' })).toBe(false)
    expect(migrationGated({ production: ['APP_ENV is production'], target: 'local' })).toBe(true)
    expect(migrationGated({ production: null, target: 'ssh' })).toBe(true)
  })
  it('lets break glass through production, never through SSH', () => {
    expect(migrationGated({ production: ['x'], target: 'local', breakGlass: true })).toBe(false)
    expect(migrationGated({ production: null, target: 'ssh', breakGlass: true })).toBe(true)
  })
  it('matches only files in database/migrations', () => {
    expect(MIGRATION_PATH.test('database/migrations/2026_10_05_101500_add_x.php')).toBe(true)
    expect(MIGRATION_PATH.test('database/migrations/../../.env')).toBe(false)
    expect(MIGRATION_PATH.test('/abs/database/migrations/2026_10_05_101500_add_x.php')).toBe(false)
  })
})

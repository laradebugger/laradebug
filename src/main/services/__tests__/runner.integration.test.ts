import { describe, it, expect, vi, beforeAll } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const laravel = process.env.LARADEBUG_TEST_LARAVEL

vi.mock('../SettingsService', () => ({
  settingsService: { get: (key: string) => (key === 'defaultTimeout' ? 30000 : null) }
}))
vi.mock('../ProjectService', () => ({ projectService: { getProjectByPath: () => null } }))
vi.mock('../../../shared/validation', () => ({ validateProjectPath: () => {} }))

// Real php, real tinker, real php-parser: the cases the hand-written rewriter got wrong
describe.skipIf(!laravel)('runner against a real Laravel project', () => {
  let service: import('../TinkerService').TinkerService
  let sessionId: string

  beforeAll(async () => {
    const dbFile = join(mkdtempSync(join(tmpdir(), 'laradebug-runner-')), 'test.sqlite')
    writeFileSync(dbFile, '')
    process.env.DB_CONNECTION = 'sqlite'
    process.env.DB_DATABASE = dbFile
    service = new (await import('../TinkerService')).TinkerService()
    sessionId = await service.startSession(laravel!)
  }, 60000)

  const run = (code: string) =>
    service.execute(sessionId, code, { interceptSql: true, interceptHttp: false })

  it('shows every expression, including after a trailing comment in an array', async () => {
    const result = await run('$data = [\n  "a" => 1, // first\n  "b" => 2,\n];')

    expect(result.status).toBe('ok')
    expect(result.blocks).toHaveLength(1)
    expect(result.blocks[0]).toMatchObject({ kind: 'expression', line: 1 })
    expect(result.blocks[0].text).toContain('"b" => 2')
  }, 30000)

  it('handles a trailing comment inside a method chain', async () => {
    const result = await run('collect([1, 2, 3])\n  ->map(fn ($n) => $n * 2) // double\n  ->sum();')

    expect(result.status).toBe('ok')
    expect(result.blocks[0].text).toBe('12')
  }, 30000)

  it('is not fooled by an output keyword inside a string', async () => {
    const result = await run('collect(["echo", "b"])->count();')

    expect(result.blocks[0].text).toBe('2')
  }, 30000)

  it.each([
    ['unset', '$a = 1;\nunset($a);\n2;'],
    ['do-while', '$i = 0;\ndo { $i++; } while ($i < 3);\n$i;'],
    ['heredoc', "$s = <<<EOT\nit's; ok\nEOT;\nstrlen($s);"],
    [
      'block comment with an apostrophe',
      "/* it's fine */ collect([1])->count();\ncollect([2, 3])->sum();"
    ]
  ])(
    'runs %s',
    async (_name, code) => {
      const result = await run(code)

      expect(result.status).toBe('ok')
      expect(result.exception).toBeNull()
      expect(result.blocks.length).toBeGreaterThan(0)
    },
    30000
  )

  it('reports a parse error on the user line, also after a pasted <?php tag', async () => {
    const result = await run('<?php\n$a = 1;\ncollect([1, 2, 3)->sum();')

    expect(result.status).toBe('error')
    expect(result.parseError?.line).toBe(3)
    expect(result.blocks).toEqual([])
  }, 30000)

  it('keeps the query and shows the dump when the code calls dd()', async () => {
    const result = await run('DB::select("select 1 as a");\ndd("stop");')

    expect(result.status).toBe('ok')
    expect(result.sqlQueries).toHaveLength(1)
    expect(result.sqlQueries[0].connection).toBe('sqlite')
    expect(result.output).toContain('"stop"')
  }, 30000)

  it('reports an exception with the user line and keeps the query before it', async () => {
    const result = await run('DB::select("select 1 as a");\nthrow new RuntimeException("boom");')

    expect(result.status).toBe('error')
    expect(result.exception?.class).toBe('RuntimeException')
    expect(result.exception?.line).toBe(2)
    expect(result.exception?.frames[0]).toMatchObject({ file: 'your code', line: 2, isUser: true })
    expect(result.sqlQueries).toHaveLength(1)
  }, 30000)

  it('survives a binary query binding', async () => {
    const result = await run('DB::select("select ? as a", ["\\xff\\xfe"]);')

    expect(result.status).toBe('ok')
    expect(result.sqlQueries).toHaveLength(1)
    expect(result.output).not.toContain('\x1E')
  }, 30000)

  it('keeps printed text in its place between blocks', async () => {
    const result = await run('1;\necho "middle\\n";\n2;')

    expect(result.blocks.map((b) => b.kind)).toEqual(['expression', 'output', 'expression'])
    expect(result.blocks[1].text).toBe('middle')
  }, 30000)

  it('accepts code without a trailing semicolon, like psysh does', async () => {
    const result = await run('$x = 2;\n$x * 3')

    expect(result.status).toBe('ok')
    expect(result.blocks.map((b) => b.text)).toEqual(['2', '6'])
  }, 30000)

  it('accepts a <?php tag after leading blank lines', async () => {
    const result = await run('\n\n<?php\n$x = 1;\ncollect([1, 2, 3)->sum();')

    expect(result.status).toBe('error')
    expect(result.parseError?.line).toBe(5)
  }, 30000)

  it('does not show the Tinker class-alias line as output', async () => {
    const result = await run('User::query()->toSql();')

    expect(result.status).toBe('ok')
    expect(result.blocks).toHaveLength(1)
    expect(result.output).not.toContain('Aliasing')
  }, 30000)

  it('strips the psysh source suffix from a dump() the code calls itself', async () => {
    const result = await run('dump("once");')

    expect(result.blocks).toEqual([{ kind: 'output', text: '"once"' }])
  }, 30000)

  it('strips console formatter tags from warnings', async () => {
    const result = await run('$arr = [];\n$v = $arr["missing"];')

    expect(result.output).not.toMatch(/<\/?warning>/)
    expect(result.output).toContain('Undefined array key')
  }, 30000)

  it('records an outgoing request that failed to connect', async () => {
    const result = await service.execute(
      sessionId,
      'Illuminate\\Support\\Facades\\Http::timeout(2)->get("http://127.0.0.1:9/x");',
      { interceptSql: false, interceptHttp: true }
    )

    expect(result.httpRequests).toHaveLength(1)
    expect(result.httpRequests[0]).toMatchObject({
      url: 'http://127.0.0.1:9/x',
      error: 'Connection failed'
    })
  }, 30000)

  it('shows expression results inside a namespace declaration', async () => {
    const result = await run('namespace Scratch;\n$x = 1;\n$x + 1;')

    expect(result.blocks.map((b) => b.text)).toEqual(['1', '2'])
  }, 30000)

  it('keeps exception frames to the user code and the app, not the psysh bootstrap', async () => {
    const result = await run('throw new RuntimeException("boom");')

    const files = result.exception!.frames.map((f) => f.file)
    expect(files[0]).toBe('your code')
    expect(files.some((f) => f.endsWith('/artisan'))).toBe(false)
    expect(result.exception!.frames.filter((f) => !f.isVendor && !f.isUser)).toEqual([])
    expect(result.exception!.frames.length).toBeLessThan(6)
  }, 30000)

  it('does not wrap dump() and ray() calls', async () => {
    const result = await run('dump("once");')

    expect(result.blocks.filter((b) => b.kind === 'expression')).toHaveLength(0)
    expect(result.output.match(/once/g)).toHaveLength(1)
  }, 30000)
})

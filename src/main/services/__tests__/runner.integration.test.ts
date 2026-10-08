import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

import type { RunBlock, ExecutionResult } from '../../../shared/types'

const laravel = process.env.LARADEBUG_TEST_LARAVEL

const textOf = (block: RunBlock): string => (block.kind === 'warning' ? block.message : block.text)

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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const valueOf = (result: ExecutionResult, i = 0): any => {
    const block = result.blocks[i]
    if (block.kind !== 'expression')
      throw new Error(`block ${i} is ${block.kind}, not an expression`)
    return block.value
  }

  it('shows every expression, including after a trailing comment in an array', async () => {
    const result = await run('$data = [\n  "a" => 1, // first\n  "b" => 2,\n];')

    expect(result.status).toBe('ok')
    expect(result.blocks).toHaveLength(1)
    expect(result.blocks[0]).toMatchObject({ kind: 'expression', line: 1 })
    expect(textOf(result.blocks[0])).toContain('"b" => 2')
  }, 30000)

  it('handles a trailing comment inside a method chain', async () => {
    const result = await run('collect([1, 2, 3])\n  ->map(fn ($n) => $n * 2) // double\n  ->sum();')

    expect(result.status).toBe('ok')
    expect(textOf(result.blocks[0])).toBe('12')
  }, 30000)

  it('is not fooled by an output keyword inside a string', async () => {
    const result = await run('collect(["echo", "b"])->count();')

    expect(textOf(result.blocks[0])).toBe('2')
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
    // In auto mode the echo would switch to explicit output, so ask for every expression
    const result = await service.execute(sessionId, '1;\necho "middle\\n";\n2;', {
      interceptSql: false,
      resultMode: 'all'
    })

    expect(result.blocks.map((b) => b.kind)).toEqual(['expression', 'output', 'expression'])
    expect(textOf(result.blocks[1])).toBe('middle')
  }, 30000)

  it('accepts code without a trailing semicolon, like psysh does', async () => {
    const result = await run('$x = 2;\n$x * 3')

    expect(result.status).toBe('ok')
    expect(result.blocks.map(textOf)).toEqual(['2', '6'])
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

    expect(result.blocks.map(textOf)).toEqual(['1', '2'])
  }, 30000)

  it('keeps exception frames to the user code and the app, not the psysh bootstrap', async () => {
    const result = await run('throw new RuntimeException("boom");')

    const files = result.exception!.frames.map((f) => f.file)
    expect(files[0]).toBe('your code')
    expect(files.some((f) => f.endsWith('/artisan'))).toBe(false)
    expect(result.exception!.frames.filter((f) => !f.isVendor && !f.isUser)).toEqual([])
    expect(result.exception!.frames.length).toBeLessThan(6)
  }, 30000)

  describe('warnings', () => {
    it('reports a PHP warning as its own block with the user line, and the run stays ok', async () => {
      const result = await run('$arr = [];\n$v = $arr["missing"];\n$v;')

      expect(result.status).toBe('ok')
      const warning = result.blocks.find((b) => b.kind === 'warning')
      expect(warning).toMatchObject({ kind: 'warning', level: 'Warning', line: 2 })
      expect(warning && 'message' in warning ? warning.message : '').toContain(
        'Undefined array key'
      )
      expect(result.output).not.toMatch(/<\/?warning>/)
    }, 30000)

    it('respects the @ operator', async () => {
      const result = await run('$arr = [];\n$v = @$arr["missing"];\n1;')

      expect(result.blocks.some((b) => b.kind === 'warning')).toBe(false)
    }, 30000)

    it('reports a deprecation', async () => {
      const result = await run('strlen(null);\n1;')

      const warning = result.blocks.find((b) => b.kind === 'warning')
      expect(warning).toMatchObject({ kind: 'warning', level: 'Deprecated', line: 1 })
    }, 30000)

    it('turns a user error into an exception', async () => {
      const result = await run('trigger_error("bad", E_USER_ERROR);')

      expect(result.status).toBe('error')
      expect(result.exception?.message).toBe('bad')
    }, 30000)
  })

  describe('trail', () => {
    it('stamps queries with the statement that ran them, numbered when it is a result', async () => {
      await run('Illuminate\\Support\\Facades\\Artisan::call("migrate", ["--force" => true]);')
      const result = await run(
        'App\\Models\\User::first();\nforeach ([1, 2] as $i) { App\\Models\\User::find($i); }\n1;'
      )
      expect(result.status).toBe('ok')
      expect(result.sqlQueries.map((q) => q.origin)).toEqual([
        { line: 1, block: 1 },
        { line: 2, block: null },
        { line: 2, block: null }
      ])
    }, 60000)

    it("a multi-line statement's queries carry its first line", async () => {
      const result = await run('App\\Models\\User::query()\n  ->where("id", ">", 0)\n  ->get();')
      expect(result.sqlQueries[0].origin).toEqual({ line: 1, block: 1 })
    }, 30000)

    it('stamps a warning with the statement it happened in', async () => {
      const result = await run('$arr = [];\n$v = $arr["missing"];\n$v;')
      const warning = result.blocks.find((b) => b.kind === 'warning')
      expect(warning && 'origin' in warning ? warning.origin : null).toEqual({ line: 2, block: 2 })
    }, 30000)

    it('gives every origin a null block in printed mode', async () => {
      const result = await run('echo "x";\nApp\\Models\\User::first();')
      expect(result.resultMode).toBe('explicit')
      expect(result.sqlQueries[0].origin).toEqual({ line: 2, block: null })
    }, 30000)

    it('puts no marker before declare, namespace or a declaration', async () => {
      const result = await run(
        'declare(strict_types=1);\nnamespace App\\Scratch;\nfunction ld_f() { return \\App\\Models\\User::first(); }\nld_f();'
      )
      expect(result.status).toBe('ok')
      expect(result.blocks.filter((b) => b.kind === 'expression')).toHaveLength(1)
      expect(result.sqlQueries[0].origin).toEqual({ line: 4, block: 1 })
    }, 30000)

    it('leaves inline HTML and <?= echo tags alone', async () => {
      const result = await run('$a = 1;\n?>hello\n<?php $b = 2;')
      expect(result.status).toBe('ok')
      expect(result.output).toContain('hello')
      expect(result.output).not.toContain('LaradebugRunner')
      const short = await run('?>x<?= 1 ?>y')
      expect(short.output.replace(/\s+/g, '')).toBe('x1y')
    }, 30000)

    it('numbers a return statement', async () => {
      const result = await run('return App\\Models\\User::first();')
      expect(result.sqlQueries[0].origin).toEqual({ line: 1, block: 1 })
    }, 30000)
  })

  describe('result modes', () => {
    const runWith = (code: string, resultMode: 'auto' | 'all' | 'explicit') =>
      service.execute(sessionId, code, { interceptSql: false, resultMode })

    it('auto: shows only what the code prints when it prints something', async () => {
      const result = await runWith('$test = 123;\necho "other";', 'auto')

      expect(result.resultMode).toBe('explicit')
      expect(result.blocks).toEqual([{ kind: 'output', text: 'other' }])
    }, 30000)

    it('auto: shows the value of a top-level return', async () => {
      const result = await runWith('$users = [1, 2, 3];\nreturn count($users);', 'auto')

      expect(result.resultMode).toBe('explicit')
      expect(result.blocks).toEqual([
        {
          kind: 'expression',
          index: 1,
          label: 'count($users)',
          line: 2,
          text: '3',
          value: { t: 'int', v: 3 }
        }
      ])
    }, 30000)

    it('auto: shows every expression when nothing is printed', async () => {
      const result = await runWith('$test = 123;\n$test + 1;', 'auto')

      expect(result.resultMode).toBe('all')
      expect(result.blocks.map(textOf)).toEqual(['123', '124'])
    }, 30000)

    it('auto: a word inside a string does not count as printing', async () => {
      const result = await runWith('$s = "echo";\nstrlen($s);', 'auto')

      expect(result.resultMode).toBe('all')
      expect(result.blocks.map(textOf)).toEqual(['"echo"', '4'])
    }, 30000)

    it('all: shows every expression even next to an echo', async () => {
      const result = await runWith('$test = 123;\necho "other";', 'all')

      expect(result.resultMode).toBe('all')
      expect(result.blocks.map((b) => b.kind)).toEqual(['expression', 'output'])
    }, 30000)

    it('explicit: shows nothing but printed output and returns', async () => {
      const result = await runWith('$test = 123;\n$test + 1;', 'explicit')

      expect(result.resultMode).toBe('explicit')
      expect(result.blocks).toEqual([])
    }, 30000)
  })

  it('gives a LaraDumps dump the line of the code run here, as ray() has it', async () => {
    const result = await run(
      [
        "$p = new \\LaraDumps\\LaraDumpsCore\\Payloads\\DumpPayload('x'); $p->setNotificationId('n');",
        '(\\LaraDumps\\LaraDumpsCore\\LaraDumps::$beforeSend)($p, true);',
        "return $p->toArray()['ide_handle'];"
      ].join('\n')
    )
    expect(result.status).toBe('ok')
    const ide = valueOf(result)
    const field = (k: string) => ide.items.find((i: { k: string }) => i.k === k)?.v.v
    expect(String(field('real_path')).split("eval()'d code").length - 1).toBeGreaterThanOrEqual(2)
    expect(field('line')).toBe('2')
  }, 30000)

  it('does not wrap dump() and ray() calls', async () => {
    const result = await run('dump("once");')

    expect(result.blocks.filter((b) => b.kind === 'expression')).toHaveLength(0)
    expect(result.output.match(/once/g)).toHaveLength(1)
  }, 30000)
  describe('value capture', () => {
    it('captures scalars, arrays and nested arrays', async () => {
      const result = await run('[1, 2.5, "x", true, null, ["k" => [3]]];')
      expect(valueOf(result)).toEqual({
        t: 'array',
        count: 6,
        list: true,
        items: [
          { k: 0, v: { t: 'int', v: 1 } },
          { k: 1, v: { t: 'float', v: 2.5 } },
          { k: 2, v: { t: 'string', v: 'x', len: 1 } },
          { k: 3, v: { t: 'bool', v: true } },
          { k: 4, v: { t: 'null' } },
          {
            k: 5,
            v: {
              t: 'array',
              count: 1,
              list: false,
              items: [
                {
                  k: 'k',
                  v: { t: 'array', count: 1, list: true, items: [{ k: 0, v: { t: 'int', v: 3 } }] }
                }
              ]
            }
          }
        ]
      })
    }, 30000)

    it('captures non-finite floats as strings', async () => {
      const result = await run('[NAN, INF, -INF];')
      expect(valueOf(result).items.map((e: { v: { v: unknown } }) => e.v.v)).toEqual([
        'NAN',
        'INF',
        '-INF'
      ])
    }, 30000)

    it('cuts a long string on a UTF-8 boundary', async () => {
      const result = await run('str_repeat("é", 10000);') // 20,000 bytes
      const node = valueOf(result)
      expect(node).toMatchObject({ t: 'string', len: 20000, cut: true })
      expect(Buffer.byteLength(node.v, 'utf8')).toBeLessThanOrEqual(10000)
      expect(node.v.endsWith('é')).toBe(true)
    }, 30000)

    it('cuts arrays at the item limit and keeps the real count', async () => {
      const result = await run('range(1, 500);')
      const node = valueOf(result)
      expect(node).toMatchObject({ t: 'array', count: 500, cut: true, list: true })
      expect(node.items).toHaveLength(200)
    }, 30000)

    it('captures object properties with their visibility', async () => {
      const result = await run(
        'new class { public $a = 1; protected $b = "two"; private $c = [3]; };'
      )
      const node = valueOf(result)
      expect(node.t).toBe('object')
      expect(node.props).toEqual([
        { n: 'a', vis: 'public', v: { t: 'int', v: 1 } },
        { n: 'b', vis: 'protected', v: { t: 'string', v: 'two', len: 3 } },
        {
          n: 'c',
          vis: 'private',
          v: { t: 'array', count: 1, list: true, items: [{ k: 0, v: { t: 'int', v: 3 } }] }
        }
      ])
    }, 30000)

    it('marks a cycle as ref', async () => {
      const result = await run('$a = new stdClass; $a->self = $a; $a;')
      const node = valueOf(result, 1)
      expect(node.props[0].v).toEqual({ t: 'ref', id: node.id })
    }, 30000)

    it('stops at the depth limit', async () => {
      const result = await run('$v = 1; for ($i = 0; $i < 12; $i++) { $v = [$v]; } $v;')
      let node = valueOf(result, 1)
      let depth = 0
      while (node.t === 'array') {
        node = node.items[0].v
        depth++
      }
      expect(node).toEqual({ t: 'depth', class: null })
      expect(depth).toBe(8)
    }, 30000)

    it('captures closures, dates, enums and resources', async () => {
      const result = await run(
        'enum Suit: string { case Hearts = "H"; }\n' +
          '[fn (int $n, $m = 2) => $n, new DateTime("2026-10-04T10:00:00+02:00"), Suit::Hearts, fopen("php://memory", "r")];'
      )
      const items = valueOf(result).items.map((e: { v: unknown }) => e.v)
      expect(items[0]).toMatchObject({ t: 'closure', sig: 'function (int $n, $m)' })
      expect(items[1]).toEqual({
        t: 'date',
        class: 'DateTime',
        v: '2026-10-04T10:00:00+02:00',
        tz: '+02:00'
      })
      expect(items[2]).toEqual({ t: 'enum', class: 'Suit', case: 'Hearts', value: 'H' })
      expect(items[3]).toEqual({ t: 'resource', kind: 'stream' })
    }, 30000)

    it('bounds the text dump as well', async () => {
      const result = await run('range(1, 500);')
      const block = result.blocks[0] as { text: string }
      expect(block.text).toContain('…300')
      expect(block.text.split('\n').length).toBeLessThan(260)
    }, 30000)

    it('captures a model with attributes, casts, dirty values and relations', async () => {
      await run('Illuminate\\Support\\Facades\\Artisan::call("migrate", ["--force" => true]);')
      const result = await run(
        '$u = App\\Models\\User::factory()->create(["name" => "Ada"]);\n' +
          '$u->name = "Ada L";\n' +
          '$u->setRelation("subjects", new Illuminate\\Database\\Eloquent\\Collection());\n' +
          '$u;'
      )
      const node = valueOf(result, 3)
      expect(node).toMatchObject({
        t: 'model',
        class: 'App\\Models\\User',
        table: 'users',
        key: { name: 'id', value: 1 },
        exists: true
      })
      const name = node.attributes.find((a: { n: string }) => a.n === 'name')
      expect(name.v).toEqual({ t: 'string', v: 'Ada L', len: 5 })
      expect(node.casts).toMatchObject({ email_verified_at: 'datetime', password: 'hashed' })
      expect(node.dirty).toEqual([{ name: 'name', original: { t: 'string', v: 'Ada', len: 3 } }])
      expect(node.relations).toEqual([
        {
          name: 'subjects',
          loaded: true,
          v: expect.objectContaining({ t: 'collection', count: 0 })
        }
      ])
    }, 60000)

    it('lists a declared relation as not loaded and casts a date attribute', async () => {
      const result = await run('App\\Models\\User::first();')
      const node = valueOf(result)
      expect(node.relations).toEqual([{ name: 'subjects', loaded: false }])
      const verified = node.attributes.find((a: { n: string }) => a.n === 'email_verified_at')
      expect(verified.v.t).toBe('date')
    }, 30000)

    it('lists relations declared on a parent class but none of the framework helpers', async () => {
      const result = await run(
        'abstract class LdBase extends Illuminate\\Database\\Eloquent\\Model {\n' +
          '  public function owner(): Illuminate\\Database\\Eloquent\\Relations\\BelongsTo { return $this->belongsTo(App\\Models\\User::class, "user_id"); }\n' +
          '}\n' +
          'class LdChild extends LdBase {\n' +
          '  protected $table = "users";\n' +
          '  public function peers(): Illuminate\\Database\\Eloquent\\Relations\\HasMany { return $this->hasMany(App\\Models\\User::class, "user_id"); }\n' +
          '}\n' +
          'new LdChild();'
      )
      const node = valueOf(result)
      expect(node.t).toBe('model')
      expect(node.relations.map((r: { name: string }) => r.name)).toEqual(['owner', 'peers'])
    }, 30000)

    it('captures a collection of models with the model class and the real count', async () => {
      await run('App\\Models\\User::factory()->count(3)->create();')
      const result = await run('App\\Models\\User::all();')
      const node = valueOf(result)
      expect(node).toMatchObject({ t: 'collection', model: 'App\\Models\\User', count: 4 })
      expect(node.items[0].v.t).toBe('model')
    }, 60000)

    it('keeps the raw value when a cast fails', async () => {
      const result = await run(
        '$m = new class extends Illuminate\\Database\\Eloquent\\Model { protected $table = "users"; protected $casts = ["payload" => "array"]; };\n' +
          '$m->setRawAttributes(["payload" => "{not json"]);\n' +
          '$m;'
      )
      const node = valueOf(result, 2)
      expect(node.t).toBe('model')
      const payload = node.attributes.find((a: { n: string }) => a.n === 'payload')
      expect(['string', 'null']).toContain(payload.v.t)
    }, 30000)

    it('loads a relation by key as a tree, and resolves null when the row is gone', async () => {
      await run('Illuminate\\Support\\Facades\\Artisan::call("migrate", ["--force" => true]);')
      // the scratch model's subjects() is hasMany(User) by user_id, which the migration lacks
      await run(
        'Illuminate\\Support\\Facades\\Schema::table("users", fn ($t) => $t->unsignedBigInteger("user_id")->nullable());'
      )
      await run('App\\Models\\User::factory()->create(["name" => "Rel"]);')
      const id = (await run('App\\Models\\User::where("name", "Rel")->value("id");')).blocks[0] as {
        text: string
      }
      const node = await service.loadRelation(laravel!, {
        class: 'App\\Models\\User',
        key: Number(id.text),
        relation: 'subjects'
      })
      expect(node).toMatchObject({ t: 'collection', count: 0 })
      expect(
        await service.loadRelation(laravel!, {
          class: 'App\\Models\\User',
          key: 999999,
          relation: 'subjects'
        })
      ).toBeNull()
      // a public method that is not a relation is refused before it runs
      await expect(
        service.loadRelation(laravel!, {
          class: 'App\\Models\\User',
          key: Number(id.text),
          relation: 'delete'
        })
      ).rejects.toThrow(/not a relation/)
      expect(
        (await run('App\\Models\\User::where("name", "Rel")->exists();')).blocks[0]
      ).toMatchObject({
        text: 'true'
      })
      await expect(
        service.loadRelation(laravel!, {
          class: 'Illuminate\\Support\\Str',
          key: 1,
          relation: 'subjects'
        })
      ).rejects.toThrow(/not a model/)
    }, 60000)

    it('folds the tree past a total node budget and says so on the root', async () => {
      // 300 × 300 × 3 nodes: each container is under maxItems, the whole tree is not
      const result = await run(
        'collect(range(1, 300))->map(fn ($i) => collect(range(1, 300))->map(fn ($j) => ["a" => $j, "b" => $j, "c" => $j]));'
      )
      const node = valueOf(result)
      expect(node.budget).toBe(true)
      const bytes = Buffer.byteLength(JSON.stringify(node), 'utf8')
      expect(bytes).toBeLessThan(1_500_000)
    }, 60000)

    it('marks only cycles as ref, not repeated enums, dates or objects', async () => {
      const result = await run(
        'enum St: string { case A = "a"; }\n' +
          '$d = new DateTime("2026-01-01T00:00:00+00:00"); $o = new stdClass; $o->x = 1;\n' +
          '[St::A, St::A, $d, $d, $o, $o];'
      )
      // three assignment statements come first; the array is the fourth block
      const items = valueOf(result, 3).items.map((e: { v: { t: string } }) => e.v.t)
      expect(items).toEqual(['enum', 'enum', 'date', 'date', 'object', 'object'])
    }, 30000)

    it('keeps the raw attribute and the dirty names when a cast throws', async () => {
      const result = await run(
        '$m = new class extends Illuminate\\Database\\Eloquent\\Model { protected $table = "users"; protected $casts = ["meta" => "encrypted:array"]; };\n' +
          '$m->setRawAttributes(["id" => 1, "meta" => "garbage"], true);\n' +
          '$m->setRawAttributes(["id" => 1, "meta" => "garbage2"]);\n' +
          '$m;'
      )
      const node = valueOf(result, 3)
      expect(node.t).toBe('model')
      const meta = node.attributes.find((a: { n: string }) => a.n === 'meta')
      expect(meta.v).toEqual({ t: 'string', v: 'garbage2', len: 8 })
      expect(node.dirty.map((d: { name: string }) => d.name)).toEqual(['meta'])
    }, 30000)

    it('still returns a block when inspecting a value throws', async () => {
      const result = await run(
        '$o = new class { public function __debugInfo() { throw new RuntimeException("no"); } }; $o;'
      )
      expect(result.status).toBe('ok')
      expect(valueOf(result, 1).t).toBe('object')
    }, 30000)
  })
  describe('request capture', () => {
    let server: import('http').Server
    let port: number
    beforeAll(async () => {
      const { createServer } = await import('http')
      server = createServer((req, res) => {
        if (req.url === '/big') {
          res.writeHead(200, { 'content-type': 'text/plain' })
          res.end('x'.repeat(2 * 1024 * 1024))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, xtest: req.headers['x-test'] ?? null }))
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      port = (server.address() as { port: number }).port
    })
    afterAll(() => server.close())

    it('stamps a request with the statement that sent it', async () => {
      const result = await service.execute(
        sessionId,
        `1;\nIlluminate\\Support\\Facades\\Http::get("http://127.0.0.1:${port}/ok");`,
        { interceptSql: false, interceptHttp: true }
      )
      expect(result.httpRequests[0].origin).toEqual({ line: 2, block: 2 })
    }, 30000)

    it('records a timing breakdown for a completed request', async () => {
      const result = await service.execute(
        sessionId,
        `Illuminate\\Support\\Facades\\Http::get("http://127.0.0.1:${port}/ok");`,
        { interceptSql: false, interceptHttp: true }
      )
      expect(result.httpRequests).toHaveLength(1)
      const timing = result.httpRequests[0].timing!
      expect(timing).toEqual({
        dns: expect.any(Number),
        connect: expect.any(Number),
        tls: 0,
        wait: expect.any(Number),
        download: expect.any(Number)
      })
      expect(result.httpRequests[0].duration).toBeGreaterThanOrEqual(timing.wait)
    }, 30000)

    it("keeps the project's own global options and still records timing", async () => {
      const result = await service.execute(
        sessionId,
        `Illuminate\\Support\\Facades\\Http::globalOptions(["headers" => ["X-Test" => "kept"]]);\n` +
          `\\LaradebugRunner::installHttpCapture();\n` +
          `Illuminate\\Support\\Facades\\Http::get("http://127.0.0.1:${port}/ok")->json();`,
        { interceptSql: false, interceptHttp: true }
      )
      const request = result.httpRequests[0]
      expect(JSON.parse(request.responseBody!).xtest).toBe('kept')
      expect(request.timing).not.toBeNull()
    }, 30000)

    it('keeps the first 64 KB of a body over 1 MB and records its size', async () => {
      const result = await service.execute(
        sessionId,
        `Illuminate\\Support\\Facades\\Http::get("http://127.0.0.1:${port}/big");`,
        { interceptSql: false, interceptHttp: true }
      )
      const request = result.httpRequests[0]
      expect(request.responseBodySize).toBe(2 * 1024 * 1024)
      expect(request.responseBody).toHaveLength(65536)
    }, 30000)
  })

  it('reports the project: php, laravel and the default connection', async () => {
    const info = await service.projectInfo(laravel!)
    expect(info.php).toMatch(/^\d+\.\d+/)
    expect(info.laravel).toMatch(/^\d+\./)
    expect(info.connection).toBe('sqlite')
    expect(info.database).toBe(process.env.DB_DATABASE)
    expect(info.environment).toBe('local')
    expect(info.host).toBe('')
  }, 30000)

  // The database drawer's calls go through the same runner in result mode. The driver comes from
  // the project's .env, so this expects the scratch project to be on sqlite there as well.
  describe('database service', () => {
    it('lists tables with their size, FK targets and timestamp columns', async () => {
      await run(`
        DB::statement('drop table if exists ld_members');
        DB::statement('drop table if exists ld_teams');
        DB::statement('create table ld_teams (id integer primary key, name text)');
        DB::statement('create table ld_members (id integer primary key, name text, team_id integer references ld_teams(id), created_at datetime, updated_at datetime)');
        DB::table('ld_teams')->insert(['name' => 'a']);
        DB::table('ld_members')->insert(['name' => 'u', 'team_id' => 1]);
      `)
      const { databaseService } = await import('../DatabaseService')
      const tables = await databaseService.getTables(laravel!)
      const members = tables.find((t) => t.name === 'ld_members')
      expect(members?.rowCount).toBe(1)
      expect(members?.references).toEqual(['ld_teams'])
      expect(members?.timestamps).toEqual(['created_at', 'updated_at'])
    }, 60000)

    it('describes a table and runs a bounded read for the model; a write is refused before it runs', async () => {
      const { databaseService } = await import('../DatabaseService')
      const ctx = { projectPath: laravel! }
      const description = await databaseService.describeTable(ctx, 'ld_members')
      expect(description.columns.map((c) => c.name)).toEqual(
        expect.arrayContaining(['id', 'name', 'team_id'])
      )
      expect(description.foreignKeys[0]).toMatchObject({
        column: 'team_id',
        referencedTable: 'ld_teams'
      })
      expect(description.rowCount).toBe(1)
      await expect(databaseService.describeTable(ctx, 'ld_nothing')).rejects.toThrow(
        /No table named/
      )

      const read = await databaseService.queryForModel(
        ctx,
        'select id, name from ld_members order by id'
      )
      expect(read.columns).toEqual(['id', 'name'])
      expect(read.rows).toEqual([{ id: 1, name: 'u' }])
      expect(read.truncated).toBe(false)

      await expect(databaseService.queryForModel(ctx, 'delete from ld_members')).rejects.toThrow(
        /writes go through/
      )
      const after = await databaseService.queryForModel(ctx, 'select count(*) as n from ld_members')
      expect(after.rows[0]).toEqual({ n: 1 })
    }, 90000)

    it('dry-runs a write and leaves the row as it was; commits it for real; a failing write leaves no transaction open', async () => {
      const { databaseService } = await import('../DatabaseService')
      const ctx = { projectPath: laravel! }
      const dry = await databaseService.dryRun(
        ctx,
        "update ld_members set name = 'dry' where id = 1"
      )
      expect(dry.affected).toBe(1)
      expect(
        (await databaseService.queryForModel(ctx, 'select name from ld_members where id = 1'))
          .rows[0]
      ).toEqual({ name: 'u' })
      const real = await databaseService.affecting(
        ctx,
        "update ld_members set name = 'real' where id = 1"
      )
      expect(real.affected).toBe(1)
      expect(
        (await databaseService.queryForModel(ctx, 'select name from ld_members where id = 1'))
          .rows[0]
      ).toEqual({ name: 'real' })
      await databaseService.affecting(ctx, "update ld_members set name = 'u' where id = 1")
      // a commit that would change another number of rows than the card showed changes nothing
      await expect(
        databaseService.affecting(ctx, "update ld_members set name = 'many' where id = 1", 5)
      ).rejects.toThrow(/now changes 1 rows \(the card said 5\)/)
      expect(
        (await databaseService.queryForModel(ctx, 'select name from ld_members where id = 1'))
          .rows[0]
      ).toEqual({ name: 'u' })
      await expect(databaseService.dryRun(ctx, 'update ld_nothing set a = 1')).rejects.toThrow()
      expect(
        (await databaseService.queryForModel(ctx, 'select count(*) as n from ld_members')).rows[0]
      ).toEqual({ n: 1 })
    }, 90000)

    it('runs one DDL statement for real and refuses a second statement', async () => {
      const { databaseService } = await import('../DatabaseService')
      const ctx = { projectPath: laravel! }
      await databaseService.runDdl(ctx, 'create table ld_glass (id integer primary key)')
      expect(
        (
          await databaseService.queryForModel(
            ctx,
            "select count(*) as n from sqlite_master where name = 'ld_glass'"
          )
        ).rows[0]
      ).toEqual({ n: 1 })
      await expect(
        databaseService.runDdl(ctx, 'drop table ld_glass; drop table ld_members')
      ).rejects.toThrow()
      await databaseService.runDdl(ctx, 'drop table ld_glass')
      expect(
        (await databaseService.queryForModel(ctx, 'select count(*) as n from ld_members')).rows[0]
      ).toEqual({ n: 1 })
    }, 60000)

    it('previews, migrates and rolls back one migration file, and leaves nothing behind', async () => {
      const { migrationService } = await import('../MigrationService')
      const { databaseService } = await import('../DatabaseService')
      const { readdirSync, rmSync, existsSync } = await import('fs')
      const ctx = { projectPath: laravel! }
      const source = `<?php
use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;
return new class extends Migration {
    public function up(): void { Schema::table('ld_members', function (Blueprint $table) { $table->string('ld_nick')->nullable(); }); }
    public function down(): void { Schema::table('ld_members', function (Blueprint $table) { $table->dropColumn('ld_nick'); }); }
};
`
      // without a migrations table the preview is skipped and none is created
      await run(`Schema::dropIfExists('migrations');`)
      const skipped = await migrationService.pretend(ctx, source)
      expect(skipped.sql).toEqual([])
      expect(
        await databaseService.queryForModel(
          ctx,
          "select count(*) as n from sqlite_master where name = 'migrations'"
        )
      ).toMatchObject({ rows: [{ n: 0 }] })
      await run(`Artisan::call('migrate:install');`)

      // a file that runs code outside Schema calls is held: parsed, never required
      const marker = `${laravel}/storage/framework/ld_held_marker`
      const sneaky = source.replace(
        'return new class',
        "file_put_contents(base_path('storage/framework/ld_held_marker'), 'ran');\nreturn new class"
      )
      const held = await migrationService.pretend(ctx, sneaky)
      expect(held.held).toMatch(/outside the migration class/)
      expect(existsSync(marker)).toBe(false)
      const inUp = source.replace(
        "Schema::table('ld_members'",
        "DB::table('ld_members')->delete(); Schema::table('ld_members'"
      )
      expect((await migrationService.pretend(ctx, inUp)).held).toMatch(/more than Schema calls/)
      expect(
        (await databaseService.queryForModel(ctx, 'select count(*) as n from ld_members')).rows[0]
      ).toEqual({ n: 1 })

      const preview = await migrationService.pretend(ctx, source)
      expect(preview.sql.join('\n')).toMatch(/alter table "ld_members" add column "ld_nick"/)
      expect(
        readdirSync(`${laravel}/storage/framework`).filter((f) =>
          f.startsWith('laradebug_pretend_')
        )
      ).toEqual([])

      const path = await migrationService.write(laravel!, 'ld_add_nick', source, null)
      try {
        expect(await migrationService.migrate(ctx, path, source)).toMatchObject({
          status: 'migrated'
        })
        const cols = (await databaseService.describeTable(ctx, 'ld_members')).columns.map(
          (c) => c.name
        )
        expect(cols).toContain('ld_nick')
        expect(await migrationService.rollback(ctx, path)).toMatchObject({ status: 'rolledBack' })
        // nothing left to roll back: reported, not claimed
        expect(await migrationService.rollback(ctx, path)).toMatchObject({ status: 'failed' })
        const after = (await databaseService.describeTable(ctx, 'ld_members')).columns.map(
          (c) => c.name
        )
        expect(after).not.toContain('ld_nick')
      } finally {
        if (existsSync(`${laravel}/${path}`)) rmSync(`${laravel}/${path}`)
      }
    }, 120000)
  })
})

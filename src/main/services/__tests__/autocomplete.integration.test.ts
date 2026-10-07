import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { execFileSync } from 'child_process'

const laravel = process.env.LARADEBUG_TEST_LARAVEL

vi.mock('../LoggerService', () => ({
  logger: { error: () => {}, debug: () => {}, info: () => {} }
}))

// Real php against a real Laravel project: what the editor offers after `Http::`
describe.skipIf(!laravel)('autocomplete against a real Laravel project', () => {
  it("lists a facade's docblock methods (Http::get, post, withToken) without the Facade plumbing", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const methods = await new AutocompleteService().getClassMethods(
      'Illuminate\\Support\\Facades\\Http',
      laravel!
    )
    const names = methods.map((m) => m.name)
    expect(names).toEqual(expect.arrayContaining(['get', 'post', 'withToken', 'fake']))
    expect(names).not.toContain('getFacadeRoot')
    expect(names).not.toContain('__callStatic')
    const get = methods.find((m) => m.name === 'get')!
    expect(get.isStatic).toBe(true)
    expect(get.parameters[0]).toEqual({ name: 'url', type: 'string', hasDefault: false })
  }, 30000)

  // The fixtures live in the scratch project (app/Support, app/Services/Payments, app/Facades,
  // app/Models/Project) and are not in its classmap until composer dump-autoload runs
  it('finds a class the classmap does not have yet, through the PSR-4 folders', async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const classes = await new AutocompleteService().getProjectClasses(laravel!)
    const money = classes.find((c) => c.name === 'App\\Support\\Money')
    expect(money).toMatchObject({ shortName: 'Money', namespace: 'App\\Support', isVendor: false })
    expect(classes.filter((c) => c.name === 'App\\Models\\User')).toHaveLength(1)
  }, 30000)

  it("lists a model's scopes as you call them: Project::active(), ownedBy($userId)", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const methods = await new AutocompleteService().getClassMethods(
      'App\\Models\\Project',
      laravel!
    )
    const names = methods.map((m) => m.name)
    expect(names).toEqual(expect.arrayContaining(['active', 'ownedBy']))
    expect(names).not.toContain('scopeActive')
    expect(methods.find((m) => m.name === 'ownedBy')).toMatchObject({
      isStatic: true,
      parameters: [{ name: 'userId', type: 'int', hasDefault: false }]
    })
  }, 30000)

  it("a custom facade over a manager resolves to the default driver's methods", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const facades = await new AutocompleteService().getProjectFacades(laravel!)
    expect(facades.find((f) => f.name === 'Payments')).toMatchObject({
      fullName: 'App\\Facades\\Payments',
      accessorClass: 'App\\Services\\Payments\\StripeGateway'
    })
  }, 60000)

  it('a soft-deleting model offers withTrashed and onlyTrashed, read from its traits; others do not', async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const service = new AutocompleteService()
    const soft = (await service.getClassMethods('App\\Models\\Deployment', laravel!)).map(
      (m) => m.name
    )
    expect(soft).toEqual(expect.arrayContaining(['withTrashed', 'onlyTrashed']))
    const plain = (await service.getClassMethods('App\\Models\\Project', laravel!)).map(
      (m) => m.name
    )
    expect(plain).not.toContain('withTrashed')
  }, 30000)

  it("a trait's methods belong to the trait, so a model's own list holds only its own", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const methods = await new AutocompleteService().getClassMethods(
      'App\\Models\\Deployment',
      laravel!
    )
    const owner = (name: string) => methods.find((m) => m.name === name)?.declaringClass
    const SOFT = 'Illuminate\\Database\\Eloquent\\SoftDeletes'
    expect(owner('bootSoftDeletes')).toBe(SOFT)
    expect(owner('withTrashed')).toBe(SOFT) // from the trait's docblock
    expect(owner('all')).toBe('Illuminate\\Database\\Eloquent\\Model')
  }, 30000)

  it("a model's properties, every way they are declared (app/Models/Invoice.php)", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const props = await new AutocompleteService().getModelProperties(
      'App\\Models\\Invoice',
      laravel!
    )
    const kind = (name: string) => props.find((p) => p.name === name)?.type
    // attributes: $fillable, casts() method, @property lines
    for (const a of ['amount_cents', 'paid_at', 'meta', 'number', 'sent_at'])
      expect(kind(a), a).toBe('attribute')
    // accessors: $appends + get…Attribute, Attribute return type, Attribute::make without a type, @property-read
    for (const a of ['total_label', 'customer_name', 'due_date', 'status_label'])
      expect(kind(a), a).toBe('accessor')
    // relationships: by the call in the body, or only by the return type
    for (const r of ['customer', 'lines', 'latestLine']) expect(kind(r), r).toBe('relationship')
    expect(props.find((p) => p.name === 'customer')?.relatedModel).toBe('App\\Models\\User')
    // the file's own import decides, not the first class with that short name
    expect(props.find((p) => p.name === 'account')?.relatedModel).toBe(
      'App\\Models\\Billing\\Account'
    )
    // nothing twice
    expect(new Set(props.map((p) => p.name)).size).toBe(props.length)
  }, 60000)

  describe('class members', () => {
    const members = async (cls: string) => {
      const { AutocompleteService } = await import('../AutocompleteService')
      return new AutocompleteService().getClassMembers(cls, laravel!)
    }

    it("Carbon: methods and properties from its parent's docblock", async () => {
      const m = await members('Illuminate\\Support\\Carbon')
      const addDays = m.methods.find((x) => x.name === 'addDays')
      expect(addDays?.isStatic).toBe(false)
      expect(addDays?.returnType).toMatch(/static|\$this|Carbon/)
      expect(m.methods.find((x) => x.name === 'format')).toBeDefined()
      expect(m.properties.find((p) => p.name === 'year')).toMatchObject({ type: 'int' })
    }, 30000)

    it('the Eloquent builder: docblock return types, and the query builder through @mixin', async () => {
      const m = await members('Illuminate\\Database\\Eloquent\\Builder')
      const ret = (n: string) => m.methods.find((x) => x.name === n)?.returnType
      expect(ret('where')).toBe('$this')
      expect(ret('get')).toMatch(/Eloquent\\Collection<int, TModel>/)
      expect(m.methods.find((x) => x.name === 'lockForUpdate')?.declaringClass).toBe(
        'Illuminate\\Database\\Query\\Builder'
      )
    }, 30000)

    it("a relation has the builder's methods through its @mixin", async () => {
      const m = await members('Illuminate\\Database\\Eloquent\\Relations\\HasMany')
      const names = m.methods.map((x) => x.name)
      expect(names).toEqual(expect.arrayContaining(['create', 'where', 'whereIn', 'get', 'first']))
    }, 30000)

    it('ancestors: the parents and interfaces, so a model, a relation or a collection is known by them', async () => {
      const rel = await members('Illuminate\\Database\\Eloquent\\Relations\\HasMany')
      expect(rel.ancestors).toContain('Illuminate\\Database\\Eloquent\\Relations\\Relation')
      const model = await members('App\\Models\\Invoice')
      expect(model.ancestors).toContain('Illuminate\\Database\\Eloquent\\Model')
      const coll = await members('Illuminate\\Database\\Eloquent\\Collection')
      expect(coll.ancestors).toEqual(
        expect.arrayContaining([
          'Illuminate\\Support\\Collection',
          'Illuminate\\Support\\Enumerable'
        ])
      )
    }, 30000)

    it("an enum's cases with their values, and its constants", async () => {
      const m = await members('App\\Enums\\InvoiceStatus')
      expect(m.constants).toEqual(
        expect.arrayContaining([
          { name: 'Draft', kind: 'case', value: 'draft' },
          { name: 'Paid', kind: 'case', value: 'paid' },
          expect.objectContaining({ name: 'DEFAULT', kind: 'constant' })
        ])
      )
      expect(m.methods.map((x) => x.name)).toEqual(
        expect.arrayContaining(['label', 'cases', 'from'])
      )
    }, 30000)

    it('a facade: the @method return types (Http::withToken returns a PendingRequest)', async () => {
      const m = await members('Illuminate\\Support\\Facades\\Http')
      expect(m.methods.find((x) => x.name === 'withToken')?.returnType).toMatch(/PendingRequest$/)
    }, 30000)
  })

  describe('string keys', () => {
    const keys = async (kind: 'config' | 'route' | 'env' | 'table') => {
      const { AutocompleteService } = await import('../AutocompleteService')
      return new AutocompleteService().getStringKeys(kind, laravel!)
    }

    it('config keys, nested with dots', async () => {
      expect(await keys('config')).toEqual(
        expect.arrayContaining([
          'app',
          'app.name',
          'database.default',
          'database.connections.mysql'
        ])
      )
    }, 60000)

    it('route names', async () => {
      expect(await keys('route')).toEqual(expect.arrayContaining(['home', 'invoices.show']))
    }, 60000)

    it('env names from the .env file, never a value', async () => {
      const names = await keys('env')
      expect(names).toEqual(expect.arrayContaining(['APP_NAME', 'APP_KEY', 'DB_CONNECTION']))
      for (const n of names) expect(n).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
    }, 60000)

    it('table names, from the connection (none when the database is down)', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'laradebug-keys-'))
      const db = join(dir, 'keys.sqlite')
      writeFileSync(db, '')
      execFileSync('sqlite3', [db, 'create table widgets (id integer primary key);'])
      const before = { c: process.env.DB_CONNECTION, d: process.env.DB_DATABASE }
      process.env.DB_CONNECTION = 'sqlite'
      process.env.DB_DATABASE = db
      try {
        expect(await keys('table')).toContain('widgets')
      } finally {
        process.env.DB_CONNECTION = before.c
        process.env.DB_DATABASE = before.d
        if (before.c === undefined) delete process.env.DB_CONNECTION
        if (before.d === undefined) delete process.env.DB_DATABASE
      }
    }, 60000)

    it('an unknown kind is refused before any PHP runs', async () => {
      const { AutocompleteService } = await import('../AutocompleteService')
      await expect(
        new AutocompleteService().getStringKeys('secrets' as never, laravel!)
      ).rejects.toThrow()
    })
  })

  it("a docblock's short names are read with the declaring file's imports; templates stay", async () => {
    const { AutocompleteService } = await import('../AutocompleteService')
    const service = new AutocompleteService()
    const report = await service.getClassMembers('App\\Support\\Report', laravel!)
    expect(report.methods.find((m) => m.name === 'invoices')?.returnType).toBe(
      '\\Illuminate\\Database\\Eloquent\\Collection<int, \\App\\Models\\Invoice>'
    )
    const builder = await service.getClassMembers(
      'Illuminate\\Database\\Eloquent\\Builder',
      laravel!
    )
    expect(builder.methods.find((m) => m.name === 'get')?.returnType).toMatch(
      /Collection<int, TModel>$/
    )
  }, 30000)
})

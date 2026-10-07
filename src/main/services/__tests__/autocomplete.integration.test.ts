import { describe, it, expect, vi } from 'vitest'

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
})

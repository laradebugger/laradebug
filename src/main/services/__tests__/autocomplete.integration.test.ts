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
})

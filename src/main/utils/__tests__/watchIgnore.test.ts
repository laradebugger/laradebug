import { describe, it, expect } from 'vitest'
import { isIgnoredByWatcher } from '../watchIgnore'

const P = '/Users/dev/Sites/shop'

describe('isIgnoredByWatcher', () => {
  it('skips dependency, tool and cache folders at any depth', () => {
    for (const dir of [
      'node_modules',
      'vendor',
      '.git',
      '.idea',
      '.vscode',
      'storage/framework',
      'storage/logs',
      'bootstrap/cache'
    ]) {
      expect(isIgnoredByWatcher(P, `${P}/${dir}`), dir).toBe(true)
      expect(isIgnoredByWatcher(P, `${P}/${dir}/a/b.php`), dir).toBe(true)
      expect(isIgnoredByWatcher(P, `${P}/packages/x/${dir}/c.php`), dir).toBe(true)
    }
  })

  it('skips log files anywhere', () => {
    expect(isIgnoredByWatcher(P, `${P}/storage/app/import.log`)).toBe(true)
    expect(isIgnoredByWatcher(P, `${P}/debug.log`)).toBe(true)
  })

  it('watches the project itself and its own code', () => {
    expect(isIgnoredByWatcher(P, P)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/app/Models/User.php`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/.laradebug/snippets/a.php`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/storage/app/file.txt`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/routes/web.php`)).toBe(false)
  })

  it('judges only the part inside the project, so a project in a vendor-named folder still works', () => {
    const inside = '/Users/dev/vendor/clients/shop'
    expect(isIgnoredByWatcher(inside, inside)).toBe(false)
    expect(isIgnoredByWatcher(inside, `${inside}/app/Http/Kernel.php`)).toBe(false)
    expect(isIgnoredByWatcher(inside, `${inside}/vendor/autoload.php`)).toBe(true)
  })

  it('matches whole folder names, not parts of them', () => {
    expect(isIgnoredByWatcher(P, `${P}/app/Vendors/Acme.php`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/resources/my_node_modules_notes.md`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/storage/frameworks/x.php`)).toBe(false)
    expect(isIgnoredByWatcher(P, `${P}/catalog.php`)).toBe(false)
  })
})

import { describe, it, expect } from 'vitest'
import { assertWithinProject, assertProjectRoot } from '../projectPaths'

const projects = [{ path: '/Users/r/Sites/app' }, { path: '/Users/r/Sites/shop/' }]

describe('assertWithinProject', () => {
  it('accepts the project folder and anything under it', () => {
    expect(() => assertWithinProject('/Users/r/Sites/app', projects)).not.toThrow()
    expect(() => assertWithinProject('/Users/r/Sites/app/routes/web.php', projects)).not.toThrow()
    expect(() => assertWithinProject('/Users/r/Sites/shop/app/Models', projects)).not.toThrow()
  })
  it('accepts a file whose name starts with two dots', () => {
    expect(() => assertWithinProject('/Users/r/Sites/app/..env.swp', projects)).not.toThrow()
  })
  it('refuses a path outside every project, traversal included', () => {
    expect(() => assertWithinProject('/Users/r/.ssh/id_rsa', projects)).toThrow(/within a project/)
    expect(() => assertWithinProject('/Users/r/Sites/app/../../.ssh/id_rsa', projects)).toThrow(
      /within a project/
    )
  })
  it('refuses a sibling folder that shares the name prefix', () => {
    expect(() => assertWithinProject('/Users/r/Sites/app-old/.env', projects)).toThrow(
      /within a project/
    )
  })
  it('refuses input that is not a plain absolute path', () => {
    for (const bad of [
      '',
      'routes/web.php',
      './app',
      '/Users/r/Sites/app/x\0.php',
      42,
      null,
      undefined,
      {}
    ])
      expect(() => assertWithinProject(bad as never, projects)).toThrow()
  })
})

describe('assertProjectRoot', () => {
  it("accepts a known project's folder, with or without a trailing slash", () => {
    expect(() => assertProjectRoot('/Users/r/Sites/app', projects)).not.toThrow()
    expect(() => assertProjectRoot('/Users/r/Sites/app/', projects)).not.toThrow()
    expect(() => assertProjectRoot('/Users/r/Sites/shop', projects)).not.toThrow()
  })
  it('refuses a folder inside a project, a parent and an unknown folder', () => {
    expect(() => assertProjectRoot('/Users/r/Sites/app/vendor', projects)).toThrow(/known project/)
    expect(() => assertProjectRoot('/Users/r/Sites', projects)).toThrow(/known project/)
    expect(() => assertProjectRoot('/tmp/evil', projects)).toThrow(/known project/)
  })
  it('refuses input that is not a plain absolute path', () => {
    for (const bad of ['', 'app', '/Users/r/Sites/app\0', 1, undefined])
      expect(() => assertProjectRoot(bad as never, projects)).toThrow()
  })
})

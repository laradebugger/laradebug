import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// Values never go into generated PHP source: the scripts run in the project folder and find it
// with getcwd(), so no folder name can break or change them
describe('AutocompleteService scripts', () => {
  const source = readFileSync(join(__dirname, '../AutocompleteService.ts'), 'utf8')

  it('never write the project path into PHP', () => {
    expect(source).not.toMatch(/'\$\{(sanitizedPath|projectPath)\}/)
    expect(source).not.toMatch(/sanitizeProjectPath/)
  })

  it('find the project files from the working directory', () => {
    expect(source).toMatch(/getcwd\(\) \. '\/vendor\/autoload\.php'/)
  })
})

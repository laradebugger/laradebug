import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FileService } from '../FileService'

describe('FileService', () => {
  let dir: string
  let service: FileService

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'laradebug-files-'))
    service = new FileService()
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  describe('readFile', () => {
    it('marks a text file as editable', async () => {
      await writeFile(join(dir, 'routes.php'), '<?php // routes')

      const result = await service.readFile(join(dir, 'routes.php'))

      expect(result.editable).toBe(true)
      expect(result.content).toBe('<?php // routes')
    })

    it('marks a binary file as not editable', async () => {
      await writeFile(join(dir, 'database.sqlite'), 'SQLite format 3')

      const result = await service.readFile(join(dir, 'database.sqlite'))

      expect(result.editable).toBe(false)
    })

    it('tells a missing file apart from one that exists but cannot be read', async () => {
      const missing = await service.readFile(join(dir, 'nope.php'))
      expect(missing).toMatchObject({ editable: false, missing: true })
      await writeFile(join(dir, 'logo.png'), 'x')
      const binary = await service.readFile(join(dir, 'logo.png'))
      expect(binary.editable).toBe(false)
      expect(binary.missing).toBeUndefined()
    })

    it('marks a file that could not be read as not editable', async () => {
      const result = await service.readFile(join(dir, 'missing.php'))

      expect(result.editable).toBe(false)
    })
  })

  describe('createFile', () => {
    it('creates a new empty file, including missing parent folders', async () => {
      const target = join(dir, 'app/Actions/Ship.php')

      const result = await service.createFile(target)

      expect(result.success).toBe(true)
      expect(await readFile(target, 'utf-8')).toBe('')
    })

    it('refuses to replace a file that already exists', async () => {
      const target = join(dir, '.env')
      await writeFile(target, 'APP_KEY=keep-me')

      const result = await service.createFile(target)

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/already exists/i)
      expect(await readFile(target, 'utf-8')).toBe('APP_KEY=keep-me')
    })
  })

  describe('renameFile', () => {
    it('renames a file', async () => {
      await writeFile(join(dir, 'a.php'), 'A')

      const result = await service.renameFile(join(dir, 'a.php'), join(dir, 'b.php'))

      expect(result.success).toBe(true)
      expect(existsSync(join(dir, 'a.php'))).toBe(false)
      expect(await readFile(join(dir, 'b.php'), 'utf-8')).toBe('A')
    })

    it('refuses to rename onto an existing file', async () => {
      await writeFile(join(dir, 'a.php'), 'A')
      await writeFile(join(dir, 'b.php'), 'B')

      const result = await service.renameFile(join(dir, 'a.php'), join(dir, 'b.php'))

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/already exists/i)
      expect(await readFile(join(dir, 'a.php'), 'utf-8')).toBe('A')
      expect(await readFile(join(dir, 'b.php'), 'utf-8')).toBe('B')
    })

    it('refuses to rename onto an existing folder', async () => {
      await writeFile(join(dir, 'a.php'), 'A')
      await mkdir(join(dir, 'app'))

      const result = await service.renameFile(join(dir, 'a.php'), join(dir, 'app'))

      expect(result.success).toBe(false)
      expect(existsSync(join(dir, 'a.php'))).toBe(true)
    })

    it('allows changing only the letter case of a name', async () => {
      await writeFile(join(dir, 'user.php'), 'U')

      const result = await service.renameFile(join(dir, 'user.php'), join(dir, 'User.php'))

      expect(result.success).toBe(true)
      expect(await readFile(join(dir, 'User.php'), 'utf-8')).toBe('U')
    })
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useFileStore } from './fileStore'
import { useConfirm } from '../composables/useConfirm'
import { useNoticeStore } from './noticeStore'

const api = {
  readFile: vi.fn(),
  writeFile: vi.fn(),
  snippetsRead: vi.fn(),
  snippetsWrite: vi.fn(),
  snippetsList: vi.fn()
}
function textFile(content: string) {
  return { content, encoding: 'utf-8', size: content.length, editable: true }
}

describe('fileStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.writeFile.mockResolvedValue({ success: true })
  })

  describe('files that cannot be edited', () => {
    beforeEach(() => {
      api.readFile.mockResolvedValue({
        content: '[Binary file: .sqlite]',
        encoding: 'binary',
        size: 0,
        editable: false
      })
    })

    it('opens a placeholder as a read-only tab', async () => {
      const store = useFileStore()

      await store.openFile('/project/database/database.sqlite')

      expect(store.activeFile?.readOnly).toBe(true)
    })

    it('never writes a read-only tab back to disk', async () => {
      const store = useFileStore()
      await store.openFile('/project/database/database.sqlite')
      const id = store.activeFileId!

      store.updateFileContent(id, '[Binary file: .sqlite]x')
      const saved = await store.saveFile(id)

      expect(saved).toBe(false)
      expect(api.writeFile).not.toHaveBeenCalled()
      expect(store.activeFile?.isDirty).toBe(false)
    })
  })

  describe('unsaved changes', () => {
    async function openDirtyFile() {
      api.readFile.mockResolvedValue(textFile('<?php'))
      const store = useFileStore()
      await store.openFile('/project/routes/web.php')
      store.updateFileContent(store.activeFileId!, '<?php // edited')
      return store
    }

    it('saves an edited text file', async () => {
      const store = await openDirtyFile()

      const saved = await store.saveFile(store.activeFileId!)

      expect(saved).toBe(true)
      expect(api.writeFile).toHaveBeenCalledWith('/project/routes/web.php', '<?php // edited')
      expect(store.unsavedCount).toBe(0)
    })

    it('counts tabs with unsaved changes', async () => {
      const store = await openDirtyFile()

      expect(store.unsavedCount).toBe(1)
    })

    it('keeps the tabs open when the user declines to discard changes', async () => {
      const store = await openDirtyFile()
      const { current, answer } = useConfirm()

      const closing = store.closeAllFiles()

      expect(current.value?.title).toBe('Unsaved changes')
      answer(false)
      expect(await closing).toBe(false)
      expect(store.openFiles).toHaveLength(1)
    })

    it('closes the tabs when the user agrees to discard changes', async () => {
      const store = await openDirtyFile()
      const { answer } = useConfirm()

      const closing = store.closeAllFiles()
      answer(true)

      expect(await closing).toBe(true)
      expect(store.openFiles).toHaveLength(0)
    })

    it('asks before closing a single tab with unsaved edits', async () => {
      const store = await openDirtyFile()
      const { current, answer } = useConfirm()

      const closing = store.requestCloseFile(store.activeFileId!)

      expect(current.value?.message).toContain('web.php')
      answer(false)
      expect(await closing).toBe(false)
      expect(store.openFiles).toHaveLength(1)
    })

    it('closes clean tabs without asking', async () => {
      api.readFile.mockResolvedValue(textFile('<?php'))
      const store = useFileStore()
      await store.openFile('/project/routes/web.php')

      const { current } = useConfirm()
      const closed = store.closeAllFiles()

      expect(current.value).toBeNull()
      expect(await closed).toBe(true)
    })
  })

  describe('changes on disk', () => {
    beforeEach(() => {
      api.readFile.mockResolvedValue(textFile('original'))
    })

    it('reloads a clean tab silently', async () => {
      const store = useFileStore()
      await store.openFile('/project/app/a.php')
      api.readFile.mockResolvedValue(textFile('from disk'))

      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })

      expect(store.activeFile?.content).toBe('from disk')
      expect(store.activeFile?.isDirty).toBe(false)
      expect(store.activeFile?.changedOnDisk).toBeFalsy()
    })

    it('flags a dirty tab instead of replacing the edits', async () => {
      const store = useFileStore()
      await store.openFile('/project/app/a.php')
      store.updateFileContent(store.activeFile!.id, 'mine')
      api.readFile.mockResolvedValue(textFile('from disk'))

      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })

      expect(store.activeFile?.content).toBe('mine')
      expect(store.activeFile?.changedOnDisk).toBe(true)
    })

    it('ignores the echo of its own save', async () => {
      const store = useFileStore()
      await store.openFile('/project/app/a.php')
      store.updateFileContent(store.activeFile!.id, 'saved')
      api.readFile.mockResolvedValue(textFile('saved'))
      await store.saveFile(store.activeFile!.id)

      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })

      expect(store.activeFile?.changedOnDisk).toBeFalsy()
      expect(store.activeFile?.content).toBe('saved')
    })

    it('reload and keep mine resolve the flag', async () => {
      const store = useFileStore()
      await store.openFile('/project/app/a.php')
      store.updateFileContent(store.activeFile!.id, 'mine')
      api.readFile.mockResolvedValue(textFile('from disk'))
      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })

      await store.reloadFromDisk(store.activeFile!.id)
      expect(store.activeFile?.content).toBe('from disk')
      expect(store.activeFile?.isDirty).toBe(false)
      expect(store.activeFile?.changedOnDisk).toBe(false)

      store.updateFileContent(store.activeFile!.id, 'mine again')
      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })
      api.readFile.mockResolvedValue(textFile('newer'))
      await store.handleFileChange({
        type: 'change',
        path: '/project/app/a.php',
        isDirectory: false
      })
      store.keepLocalChanges(store.activeFile!.id)
      expect(store.activeFile?.changedOnDisk).toBe(false)
      expect(store.activeFile?.content).toBe('mine again')
    })
  })
})

describe('fileStore: snippet tabs', () => {
  const ref = {
    scope: 'project' as const,
    projectId: 'p1',
    folder: 'deployments',
    slug: 'failed-deployments'
  }
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.snippetsRead.mockResolvedValue("D::where(${1:'f'});")
    api.snippetsWrite.mockResolvedValue(undefined)
  })

  it('opens a php tab named from the slug, read through the snippet IPC', async () => {
    const f = useFileStore()
    await f.openSnippet(ref)
    expect(api.snippetsRead).toHaveBeenCalledWith(ref)
    expect(api.readFile).not.toHaveBeenCalled()
    expect(f.activeFile).toMatchObject({
      name: 'Failed deployments',
      language: 'php',
      snippet: ref,
      content: "D::where(${1:'f'});"
    })
    await f.openSnippet(ref)
    expect(f.openFiles).toHaveLength(1)
  })

  it('saves through the snippet IPC, not writeFile', async () => {
    const f = useFileStore()
    await f.openSnippet(ref)
    f.updateFileContent(f.activeFileId!, 'x();')
    expect(f.activeFile?.isDirty).toBe(true)
    expect(await f.saveFile(f.activeFileId!)).toBe(true)
    expect(api.snippetsWrite).toHaveBeenCalledWith(ref, 'x();')
    expect(api.writeFile).not.toHaveBeenCalled()
    expect(f.activeFile?.isDirty).toBe(false)
  })

  it('saving a snippet tab refreshes the snippet listing', async () => {
    api.snippetsList.mockResolvedValue({ folders: [], snippets: [] })
    const f = useFileStore()
    await f.openSnippet(ref)
    f.updateFileContent(f.activeFileId!, 'y();')
    await f.saveFile(f.activeFileId!)
    await new Promise((r) => setTimeout(r, 0))
    expect(api.snippetsList).toHaveBeenCalled()
  })

  it('a dirty snippet tab counts as unsaved', async () => {
    const f = useFileStore()
    await f.openSnippet(ref)
    f.updateFileContent(f.activeFileId!, 'changed')
    expect(f.unsavedCount).toBe(1)
  })
})

describe('fileStore: saving a snippet tab safely', () => {
  const ref = { scope: 'project' as const, projectId: 'p1', folder: null, slug: 'x' }
  beforeEach(async () => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.snippetsRead.mockResolvedValue('one();')
    api.snippetsWrite.mockResolvedValue(undefined)
    api.snippetsList.mockResolvedValue({ folders: [], snippets: [] })
    await useFileStore().openSnippet(ref)
    useFileStore().updateFileContent(useFileStore().activeFileId!, 'mine();')
  })
  const tab = () => useFileStore().activeFile!

  it('a failed save says why and keeps the edits', async () => {
    api.snippetsWrite.mockRejectedValue(new Error('… Error: unwritable: /p/.laradebug/snippets'))
    expect(await useFileStore().saveFile(tab().id)).toBe(false)
    expect(useNoticeStore().notices.at(-1)?.message).toBe("Can't write to /p/.laradebug/snippets")
    expect(tab().isDirty).toBe(true)
  })

  it('a version changed on disk since it opened is never overwritten', async () => {
    api.snippetsRead.mockResolvedValue('pulled();')
    expect(await useFileStore().saveFile(tab().id)).toBe(false)
    expect(api.snippetsWrite).not.toHaveBeenCalled()
    expect(tab().changedOnDisk).toBe(true)
  })

  it('Keep mine lets the next save write; Reload takes the disk version', async () => {
    api.snippetsRead.mockResolvedValue('pulled();')
    await useFileStore().saveFile(tab().id)
    useFileStore().keepLocalChanges(tab().id)
    expect(await useFileStore().saveFile(tab().id)).toBe(true)
    expect(api.snippetsWrite).toHaveBeenCalledWith(ref, 'mine();')
    useFileStore().updateFileContent(tab().id, 'again();')
    await useFileStore().reloadFromDisk(tab().id)
    expect(tab().content).toBe('pulled();')
    expect(tab().isDirty).toBe(false)
  })
})

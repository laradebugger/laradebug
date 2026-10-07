import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { SnippetListing, SnippetRef, SnippetScope } from '@shared/types'
import { useProjectStore } from './projectStore'
import { notify } from './noticeStore'
import { useFileStore } from './fileStore'

const EMPTY: SnippetListing = { folders: [], snippets: [] }

/**
 * The snippets of both scopes, as main lists them. Every change goes through main by ref and is
 * followed by a refresh; a failure says why in a notice and returns false.
 */
export const useSnippetsStore = defineStore('snippets', () => {
  const project = ref<SnippetListing>(EMPTY)
  const global = ref<SnippetListing>(EMPTY)
  const projects = useProjectStore()

  /** Main's errors come as "…Error: exists: /path"; the user gets a sentence */
  function errorText(e: unknown): string {
    const text = e instanceof Error ? e.message : String(e)
    const m = /\b(exists|unwritable|invalid|escape): ?(.*)$/.exec(text)
    if (!m) return text
    if (m[1] === 'exists') return 'A snippet with that name exists'
    if (m[1] === 'unwritable') return `Can't write to ${m[2]}`
    return `Not a valid snippet: ${m[2]}`
  }

  async function refresh(): Promise<void> {
    const projectId = projects.activeProject?.id
    const [g, p] = await Promise.allSettled([
      window.electronAPI.snippetsList('global', undefined),
      projectId ? window.electronAPI.snippetsList('project', projectId) : Promise.resolve(EMPTY)
    ])
    global.value = g.status === 'fulfilled' ? g.value : EMPTY
    project.value = p.status === 'fulfilled' ? p.value : EMPTY
  }

  async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
    try {
      const out = await work()
      await refresh()
      return out
    } catch (e) {
      notify({ kind: 'error', message: errorText(e) })
      return null
    }
  }

  const ok = (v: unknown) => v !== null

  async function save(ref: SnippetRef, code: string, create = false): Promise<boolean> {
    return ok(
      await attempt(() => window.electronAPI.snippetsWrite(ref, code, create).then(() => true))
    )
  }
  // The same snippet: scope, project (for this project's) and the place it sits
  const sameScope = (a: { scope: SnippetScope; projectId?: string }, b: typeof a) =>
    a.scope === b.scope && (a.scope === 'global' || a.projectId === b.projectId)
  const same = (a: SnippetRef, b: SnippetRef) =>
    sameScope(a, b) && a.folder === b.folder && a.slug === b.slug

  async function relocated(ref: SnippetRef, work: () => Promise<SnippetRef>) {
    const next = await attempt(work)
    if (next) useFileStore().retargetSnippets((r) => (same(r, ref) ? next : null))
    return next
  }
  const rename = (ref: SnippetRef, slug: string) =>
    relocated(ref, () => window.electronAPI.snippetsRename(ref, slug))
  const move = (ref: SnippetRef, folder: string | null) =>
    relocated(ref, () => window.electronAPI.snippetsMove(ref, folder))
  // Into `folder` when given (a drop on a folder); without it the copy keeps the folder name
  const copy = (ref: SnippetRef, toScope: SnippetScope, folder?: string | null) =>
    attempt(() =>
      folder === undefined
        ? window.electronAPI.snippetsCopy(ref, toScope, projects.activeProject?.id ?? undefined)
        : window.electronAPI.snippetsCopy(
            ref,
            toScope,
            projects.activeProject?.id ?? undefined,
            folder
          )
    )
  type TrashTarget = Parameters<typeof window.electronAPI.snippetsTrash>[0]
  async function trash(target: TrashTarget) {
    const done = await attempt(() => window.electronAPI.snippetsTrash(target).then(() => true))
    if (done) {
      useFileStore().closeSnippets((r) =>
        'slug' in target ? same(r, target) : sameScope(r, target) && r.folder === target.folder
      )
    }
    return done
  }
  const createFolder = (scope: SnippetScope, slug: string) =>
    attempt(() =>
      window.electronAPI
        .snippetsCreateFolder(
          scope,
          slug,
          scope === 'project' ? projects.activeProject?.id : undefined
        )
        .then(() => true)
    )
  async function renameFolder(scope: SnippetScope, slug: string, newSlug: string) {
    const projectId = scope === 'project' ? projects.activeProject?.id : undefined
    const done = await attempt(() =>
      window.electronAPI.snippetsRenameFolder(scope, slug, newSlug, projectId).then(() => true)
    )
    if (done) {
      useFileStore().retargetSnippets((r) =>
        sameScope(r, { scope, projectId }) && r.folder === slug ? { ...r, folder: newSlug } : null
      )
    }
    return done
  }

  return {
    project,
    global,
    refresh,
    errorText,
    save,
    rename,
    move,
    copy,
    trash,
    createFolder,
    renameFolder
  }
})

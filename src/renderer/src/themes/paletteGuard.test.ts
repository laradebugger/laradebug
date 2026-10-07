import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

// happy-dom gives import.meta.url a non-file scheme; the tests run from the repo root
const ROOT = resolve(process.cwd(), 'src/renderer/src')
const SKIP_DIRS = ['themes']
const SKIP_FILES = ['utils/fileIcons.ts', 'utils/icon_associations.json']

/** Files the sweep has not reached yet; each sweep task removes its own. */
export const PENDING: string[] = [
  'components/Assistant/AIErrorCard.vue',
  'components/Assistant/AnswerMessage.vue',
  'components/Database/CellEditor.vue',
  'components/Database/DatabaseGrid.vue',
  'components/Database/RowInspectorField.vue',
  'components/Database/RowInspectorModal.vue',
  'components/Database/renderers/BlobRenderer.vue',
  'components/Database/renderers/BooleanRenderer.vue',
  'components/Database/renderers/DateRenderer.vue',
  'components/Database/renderers/JsonRenderer.vue',
  'components/Database/renderers/NullRenderer.vue',
  'components/Database/renderers/NumberRenderer.vue',
  'components/Database/renderers/StringRenderer.vue',
  'components/Detail/ModelView.vue',
  'components/Editor/CaptureSettingsModal.vue',
  'components/Editor/DebuggerInstallModal.vue',
  'components/Editor/EditorContainer.vue',
  'components/Editor/OutputPanel.vue',
  'components/Layout/BreakGlassBar.vue',
  'components/Layout/BreakGlassModal.vue',
  'components/Layout/ProjectMenu.vue',
  'components/Layout/ProjectPreview.vue',
  'components/Layout/ServiceStatusIndicators.vue',
  'components/Layout/TopBar.vue',
  'components/Mosaic/DumpsPanel.vue',
  'components/Mosaic/LedgerRow.vue',
  'components/Mosaic/LogsPanel.vue',
  'components/Mosaic/QueriesPanel.vue',
  'components/Mosaic/RequestsPanel.vue',
  'components/Onboarding/ClaudeCodePermissionsModal.vue',
  'components/Onboarding/OnboardingModal.vue',
  'components/Settings/pages/RemoteServersPage.vue',
  'components/Settings/parts/PrefToggle.vue',
  'components/Sidebar/FileBrowser.vue',
  'components/Sidebar/FileTreeItem.vue',
  'components/Sidebar/HistoryTab.vue',
  'components/Tabs/FileTabs.vue',
  'components/UI/AboutModal.vue',
  'components/UI/ConfirmModal.vue',
  'components/UI/ContextMenu.vue',
  'components/UI/DeleteConfirmModal.vue',
  'components/UI/DetailModal.vue',
  'components/UI/ExceptionView.vue',
  'components/UI/FileActionModal.vue',
  'components/UI/PortConflictModal.vue'
]

/** Exact tokens a file may keep, each with its reason. */
const ALLOWED: Record<string, string[]> = {
  // The dim behind a modal is black in both themes: a shade, not a theme colour
  'components/UI/BaseModal.vue': ['bg-black']
}

const HUES =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
const RULES: Array<[string, RegExp]> = [
  [
    'palette class',
    new RegExp(
      `(?<![\\w-])(?:[a-z-]+:)*(?:text|bg|border(?:-[lrtbxy])?|ring|fill|stroke|outline|divide|decoration|from|via|to|placeholder|caret|shadow)-(?:${HUES})-\\d{2,3}(?:/\\d+)?(?![\\w-])`,
      'g'
    )
  ],
  [
    'white/black class',
    /(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border)-(?:white|black)(?:\/\d+)?(?![\w-])/g
  ],
  ['hex colour', /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b|#fff\b|#000\b/g],
  // A solid status fill carrying text (a destructive button, a badge); a bar or a dot without text is fine
  [
    'solid status fill with text',
    /bg-\[var\(--(?:error|success|warning|info)-color\)\](?!\/)[^"'`]*\btext-|\btext-[^"'`]*bg-\[var\(--(?:error|success|warning|info)-color\)\](?!\/)/g
  ],
  // Status text on its own fill written with arbitrary values (fails AA in light for ok and warn)
  [
    'status text on its soft fill',
    /bg-\[var\(--(success|warning)-color\)\]\/\d+[^"'`]*text-\[var\(--\1-color\)\]|text-\[var\(--(success|warning)-color\)\][^"'`]*bg-\[var\(--\2-color\)\]\/\d+/g
  ],
  ['runtime theme class', /`theme-\$\{|'theme-'\s*\+|"theme-"\s*\+/g]
]
/** Status-coloured text on its own soft fill (ok, warn) or on a chip (ok, warn, log, dump) fails AA in light. */
const SOFT_CLASH =
  /class(?:Name)?=?["'`:][^"'`]*\btheme-(ok|warn)-soft\b[^"'`]*\btheme-\1\b|class(?:Name)?=?["'`:][^"'`]*\btheme-(ok|warn)\b[^"'`]*\btheme-\2-soft\b|class(?:Name)?=?["'`:][^"'`]*\btheme-bg-tertiary\b[^"'`]*\btheme-(?:ok|warn|log|dump)\b(?!-)|class(?:Name)?=?["'`:][^"'`]*\btheme-(?:ok|warn|log|dump)\b(?!-)[^"'`]*\btheme-bg-tertiary\b/g

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    const rel = relative(ROOT, p)
    if (statSync(p).isDirectory()) return SKIP_DIRS.includes(rel) ? [] : files(p)
    if (!/\.(vue|ts)$/.test(name) || /\.test\.ts$/.test(name) || SKIP_FILES.includes(rel)) return []
    return [rel]
  })
}

function violations(): string[] {
  const out: string[] = []
  for (const rel of files(ROOT)) {
    if (PENDING.includes(rel)) continue
    const lines = readFileSync(join(ROOT, rel), 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const [name, re] of RULES) {
        for (const m of line.matchAll(re)) {
          if ((ALLOWED[rel] ?? []).includes(m[0])) continue
          out.push(`${rel}:${i + 1} ${name}: ${m[0]}`)
        }
      }
      for (const m of line.matchAll(SOFT_CLASH))
        out.push(`${rel}:${i + 1} status text on its soft fill: ${m[0]}`)
    })
  }
  return out
}

describe('palette guard', () => {
  it('no component colour bypasses the theme', () => {
    expect(violations()).toEqual([])
  })
  it('lists only files that still exist as pending', () => {
    const all = files(ROOT)
    expect(PENDING.filter((p) => !all.includes(p))).toEqual([])
  })
})

import type { Component } from 'vue'
import type { PreferencesPage } from '../../../stores/settingsStore'
import PlaceholderPage from './PlaceholderPage.vue'
import GeneralPage from './GeneralPage.vue'
import EditorPage from './EditorPage.vue'
import CapturePage from './CapturePage.vue'
import AssistantPage from './AssistantPage.vue'

export interface PageInfo {
  id: PreferencesPage
  label: string
  group: 'app' | 'project'
  component: Component
  resettable: boolean
}

// The sidebar's pages, in order: the app's first, then the open project's
export const PAGES: PageInfo[] = [
  { id: 'general', label: 'General', group: 'app', component: GeneralPage, resettable: true },
  { id: 'editor', label: 'Editor', group: 'app', component: EditorPage, resettable: true },
  {
    id: 'assistant',
    label: 'Assistant',
    group: 'app',
    component: AssistantPage,
    resettable: true
  },
  { id: 'capture', label: 'Capture', group: 'app', component: CapturePage, resettable: true },
  {
    id: 'environment',
    label: 'Environment',
    group: 'project',
    component: PlaceholderPage,
    resettable: true
  },
  {
    id: 'remotes',
    label: 'Remote servers',
    group: 'project',
    component: PlaceholderPage,
    resettable: false
  },
  {
    id: 'database',
    label: 'Database',
    group: 'project',
    component: PlaceholderPage,
    resettable: true
  }
]

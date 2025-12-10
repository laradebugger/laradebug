import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { OutputFormat } from '../types'

export interface SQLQuery {
  query: string
  bindings: unknown[]
  time: number
}

export interface Tab {
  id: string
  name: string
  projectId: string
  code: string
  output: string
  outputFormat: OutputFormat
  sessionId: string | null
  isExecuting: boolean
  sqlQueries: SQLQuery[]
  showSqlPanel: boolean
}

export const useTabStore = defineStore('tab', () => {
  const tabs = ref<Tab[]>([])
  const activeTabId = ref<string | null>(null)

  const activeTab = computed(() => {
    return tabs.value.find(t => t.id === activeTabId.value) || null
  })

  const tabsForProject = computed(() => {
    return (projectId: string) => tabs.value.filter(t => t.projectId === projectId)
  })

  function createTab(projectId: string, name?: string): Tab {
    const tab: Tab = {
      id: crypto.randomUUID(),
      name: name || `Tab ${tabs.value.filter(t => t.projectId === projectId).length + 1}`,
      projectId,
      code: '',
      output: '',
      outputFormat: 'plain',
      sessionId: null,
      isExecuting: false,
      sqlQueries: [],
      showSqlPanel: true  // Open by default, user can close
    }

    tabs.value.push(tab)
    activeTabId.value = tab.id

    return tab
  }

  function closeTab(tabId: string) {
    const index = tabs.value.findIndex(t => t.id === tabId)
    if (index === -1) return

    const tab = tabs.value[index]

    // Stop the session if running
    if (tab.sessionId) {
      window.electronAPI.stopSession(tab.sessionId).catch(console.error)
    }

    tabs.value.splice(index, 1)

    // Update active tab if needed
    if (activeTabId.value === tabId) {
      const projectTabs = tabs.value.filter(t => t.projectId === tab.projectId)
      activeTabId.value = projectTabs[Math.min(index, projectTabs.length - 1)]?.id || null
    }
  }

  function setActiveTab(tabId: string) {
    activeTabId.value = tabId
  }

  function updateTabCode(tabId: string, code: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.code = code
    }
  }

  function updateTabOutput(tabId: string, output: string, outputFormat?: OutputFormat) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.output = output
      if (outputFormat) {
        tab.outputFormat = outputFormat
      }
    }
  }

  function setTabOutputFormat(tabId: string, outputFormat: OutputFormat) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.outputFormat = outputFormat
    }
  }

  function appendTabOutput(tabId: string, output: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.output += output
    }
  }

  function setTabSession(tabId: string, sessionId: string | null) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.sessionId = sessionId
    }
  }

  function setTabExecuting(tabId: string, isExecuting: boolean) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.isExecuting = isExecuting
    }
  }

  function renameTab(tabId: string, name: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.name = name
    }
  }

  function updateTabSqlQueries(tabId: string, queries: SQLQuery[]) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.sqlQueries = queries
    }
  }

  function toggleSqlPanel(tabId: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.showSqlPanel = !tab.showSqlPanel
    }
  }

  function setSqlPanelVisible(tabId: string, visible: boolean) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.showSqlPanel = visible
    }
  }

  return {
    tabs,
    activeTab,
    activeTabId,
    tabsForProject,
    createTab,
    closeTab,
    setActiveTab,
    updateTabCode,
    updateTabOutput,
    appendTabOutput,
    setTabSession,
    setTabExecuting,
    setTabOutputFormat,
    renameTab,
    updateTabSqlQueries,
    toggleSqlPanel,
    setSqlPanelVisible
  }
})

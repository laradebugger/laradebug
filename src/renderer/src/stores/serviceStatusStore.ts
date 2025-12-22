import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  ServiceStatuses,
  EnvConfig,
  ServiceStatus as _ServiceStatus
} from '../../../shared/types'

export const useServiceStatusStore = defineStore('serviceStatus', () => {
  const statuses = ref<ServiceStatuses>({
    nginx: 'unknown',
    database: 'unknown',
    queue: 'unknown',
    cache: 'unknown',
    lastChecked: null
  })

  const envConfig = ref<EnvConfig>({
    dbConnection: null,
    dbHost: null,
    dbPort: null,
    cacheDriver: null,
    redisHost: null,
    redisPort: null,
    queueConnection: null
  })

  const isChecking = ref(false)
  const currentProjectPath = ref<string | null>(null)

  // Computed helpers for tooltip content
  const nginxTooltip = computed(() => {
    const status = statuses.value.nginx
    return `Nginx: ${status}`
  })

  const databaseTooltip = computed(() => {
    if (!envConfig.value.dbConnection) return 'Database: Not configured'
    const status = statuses.value.database
    const driver = envConfig.value.dbConnection
    const host = envConfig.value.dbHost || 'localhost'
    const port = envConfig.value.dbPort || getDefaultPort(driver)
    return `Database (${driver}): ${status}\n${host}:${port}`
  })

  const cacheTooltip = computed(() => {
    const driver = envConfig.value.cacheDriver || 'unknown'
    const status = statuses.value.cache
    if (driver === 'redis') {
      const host = envConfig.value.redisHost || 'localhost'
      const port = envConfig.value.redisPort || 6379
      return `Cache (${driver}): ${status}\n${host}:${port}`
    }
    return `Cache (${driver}): ${status}`
  })

  const queueTooltip = computed(() => {
    const connection = envConfig.value.queueConnection || 'sync'
    const status = statuses.value.queue
    return `Queue (${connection}): ${status}`
  })

  function getDefaultPort(driver: string): number {
    const ports: Record<string, number> = {
      mysql: 3306,
      mariadb: 3306,
      pgsql: 5432,
      sqlsrv: 1433
    }
    return ports[driver] || 3306
  }

  async function checkStatuses(projectPath: string) {
    if (isChecking.value) return

    isChecking.value = true
    currentProjectPath.value = projectPath

    // Set all to 'checking' state
    statuses.value = {
      nginx: 'checking',
      database: 'checking',
      queue: 'checking',
      cache: 'checking',
      lastChecked: null
    }

    try {
      const result = await window.electronAPI.checkServiceStatus(projectPath)
      statuses.value = result.statuses
      envConfig.value = result.envConfig
    } catch (error) {
      console.error('Failed to check service statuses:', error)
      // Reset to unknown on error
      statuses.value = {
        nginx: 'unknown',
        database: 'unknown',
        queue: 'unknown',
        cache: 'unknown',
        lastChecked: new Date().toISOString()
      }
    } finally {
      isChecking.value = false
    }
  }

  function resetStatuses() {
    statuses.value = {
      nginx: 'unknown',
      database: 'unknown',
      queue: 'unknown',
      cache: 'unknown',
      lastChecked: null
    }
    envConfig.value = {
      dbConnection: null,
      dbHost: null,
      dbPort: null,
      cacheDriver: null,
      redisHost: null,
      redisPort: null,
      queueConnection: null
    }
    currentProjectPath.value = null
  }

  return {
    statuses,
    envConfig,
    isChecking,
    currentProjectPath,
    nginxTooltip,
    databaseTooltip,
    cacheTooltip,
    queueTooltip,
    checkStatuses,
    resetStatuses
  }
})

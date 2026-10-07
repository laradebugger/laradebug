import { ref, watch, onMounted } from 'vue'
import type { ClassInfo, MethodInfo, FunctionInfo, FacadeInfo, ModelPropertyInfo } from '../types'

export function useAutocomplete(projectPath: () => string | undefined) {
  const classes = ref<ClassInfo[]>([])
  const functions = ref<FunctionInfo[]>([])
  const facades = ref<FacadeInfo[]>([])
  const eloquentMethods = ref<MethodInfo[]>([])
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  // Cache for method info
  const methodCache = new Map<string, MethodInfo[]>()
  // Cache for model properties
  const modelPropertiesCache = new Map<string, ModelPropertyInfo[]>()

  async function loadClasses(): Promise<void> {
    const path = projectPath()
    if (!path) return

    isLoading.value = true
    error.value = null

    try {
      classes.value = await window.electronAPI.getProjectClasses(path)
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load classes'
      console.error('Failed to load classes:', e)
    } finally {
      isLoading.value = false
    }
  }

  // Main caches (classes for 30 s, so a new class shows up); asking it each time is cheap
  async function getClasses(): Promise<ClassInfo[]> {
    await loadClasses()
    return classes.value
  }

  async function getMethods(className: string): Promise<MethodInfo[]> {
    const path = projectPath()
    if (!path) return []

    const cacheKey = `${path}:${className}`

    try {
      // main caches for 30 s; an edited class shows its new methods after that
      const methods = await window.electronAPI.getClassMethods(className, path)
      methodCache.set(cacheKey, methods)
      return methods
    } catch (e) {
      console.error(`Failed to get methods for ${className}:`, e)
      return []
    }
  }

  async function loadFunctions(): Promise<void> {
    const path = projectPath()
    if (!path) return

    try {
      functions.value = await window.electronAPI.getProjectFunctions(path)
    } catch (e) {
      console.error('Failed to load functions:', e)
    }
  }

  async function getFunctions(): Promise<FunctionInfo[]> {
    if (functions.value.length === 0) {
      await loadFunctions()
    }
    return functions.value
  }

  async function loadFacades(): Promise<void> {
    const path = projectPath()
    if (!path) return

    try {
      facades.value = await window.electronAPI.getProjectFacades(path)
    } catch (e) {
      console.error('Failed to load facades:', e)
    }
  }

  async function getFacades(): Promise<FacadeInfo[]> {
    if (facades.value.length === 0) {
      await loadFacades()
    }
    return facades.value
  }

  async function loadEloquentMethods(): Promise<void> {
    const path = projectPath()
    if (!path) return

    try {
      eloquentMethods.value = await window.electronAPI.getEloquentMethods(path)
    } catch (e) {
      console.error('Failed to load Eloquent methods:', e)
    }
  }

  async function getEloquentMethods(): Promise<MethodInfo[]> {
    if (eloquentMethods.value.length === 0) {
      await loadEloquentMethods()
    }
    return eloquentMethods.value
  }

  async function getModelProperties(modelClass: string): Promise<ModelPropertyInfo[]> {
    const path = projectPath()
    if (!path) return []

    const cacheKey = `${path}:${modelClass}`

    if (modelPropertiesCache.has(cacheKey)) {
      return modelPropertiesCache.get(cacheKey)!
    }

    try {
      const properties = await window.electronAPI.getModelProperties(modelClass, path)
      modelPropertiesCache.set(cacheKey, properties)
      return properties
    } catch (e) {
      console.error(`Failed to get model properties for ${modelClass}:`, e)
      return []
    }
  }

  function clearCache(): void {
    classes.value = []
    functions.value = []
    facades.value = []
    eloquentMethods.value = []
    methodCache.clear()
    modelPropertiesCache.clear()
  }

  // Reload classes when project changes
  watch(projectPath, (newPath, oldPath) => {
    if (newPath !== oldPath) {
      clearCache()
      if (newPath) {
        loadClasses()
      }
    }
  })

  // Load classes on mount if project is set
  onMounted(() => {
    if (projectPath()) {
      loadClasses()
    }
  })

  return {
    classes,
    functions,
    facades,
    eloquentMethods,
    isLoading,
    error,
    getClasses,
    getMethods,
    getFunctions,
    getFacades,
    getEloquentMethods,
    getModelProperties,
    loadClasses,
    loadFunctions,
    loadFacades,
    loadEloquentMethods,
    clearCache
  }
}

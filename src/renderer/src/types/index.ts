// Re-export all types from shared module
// This allows renderer components to import from '../types' or '../../types'
export * from '../../../shared/types'

// The ElectronAPI interface is defined in preload/index.ts and exposed via contextBridge
// Window.electronAPI typing comes from preload/index.ts declaration

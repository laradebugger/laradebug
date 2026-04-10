import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import monacoEditorPlugin from 'vite-plugin-monaco-editor'

// Cast the plugin to avoid TypeScript issues with the default export
const monacoPlugin = (monacoEditorPlugin as unknown as { default: typeof monacoEditorPlugin }).default

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        // Don't externalize ESM packages - they need to be bundled
        exclude: ['electron-store', 'prettier', '@prettier/plugin-php']
      })
    ],
    build: {
      rollupOptions: {
        external: ['better-sqlite3']
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    publicDir: resolve('src/renderer/public'),
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [
      vue(),
      monacoPlugin({
        languageWorkers: ['editorWorkerService', 'json', 'html', 'css', 'typescript'],
        customWorkers: [
          {
            label: 'php',
            entry: 'monaco-editor/esm/vs/basic-languages/php/php'
          }
        ]
      })
    ]
  }
})

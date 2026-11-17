import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import monacoEditorPlugin from 'vite-plugin-monaco-editor'

// Cast the plugin to avoid TypeScript issues with the default export
const monacoPlugin = (monacoEditorPlugin as unknown as { default: typeof monacoEditorPlugin })
  .default

export default defineConfig({
  main: {
    build: {
      externalizeDeps: {
        // Don't externalize ESM packages - they need to be bundled
        exclude: ['electron-store', 'chokidar', 'prettier', '@prettier/plugin-php']
      }
    }
  },
  preload: {
    build: {
      // The window is sandboxed: its preload can only require('electron'), so everything else
      // it imports has to be bundled in
      externalizeDeps: false
    }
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

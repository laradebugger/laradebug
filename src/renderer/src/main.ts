import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { install as VueMonacoEditorPlugin } from '@guolao/vue-monaco-editor'
import App from './App.vue'
import './assets/main.css'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(VueMonacoEditorPlugin, {
  paths: {
    // Use CDN for Monaco workers - this avoids build issues
    vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.55.0/min/vs'
  }
})

app.mount('#app')

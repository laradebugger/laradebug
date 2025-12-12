import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { install as VueMonacoEditorPlugin } from '@guolao/vue-monaco-editor'
import App from './App.vue'
import './assets/main.css'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
// Monaco workers are bundled locally by vite-plugin-monaco-editor
// No CDN required - works offline
app.use(VueMonacoEditorPlugin)

app.mount('#app')

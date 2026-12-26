import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'


/** GLB 模型内联成 data URL 模块：生产环境用 file:// 加载页面时也能读到，不触犯 CSP 的 connect-src。 */
function inlineGlb(): Plugin {
  return {
    name: 'mellow-inline-glb',
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith('.glb?inline')) return null
      const file = id.slice(0, -'?inline'.length)
      this.addWatchFile(file)
      const data = await readFile(file)
      return `export default "data:model/gltf-binary;base64,${data.toString('base64')}"`
    },
  }
}

/** The built renderer loads only its own files; the page never needs the network. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'mellow-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'"
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
    },
  }
}

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  // The package is an ES module, so the preload would be built as ESM by default. A sandboxed
  // preload must be CommonJS, so its format is fixed here and it is emitted as index.cjs.
  preload: { build: { rollupOptions: {
    input: {
      index: resolve(__dirname, 'src/preload/index.ts'),
      'pet-news-report': resolve(__dirname, 'src/preload/pet-news-report.ts'),
    },
    output: { format: 'cjs' },
  } } },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [inlineGlb(), react(), contentSecurityPolicy()],
    // 大厅、桌宠，以及可独立获得焦点的聊天窗和资讯简报。
    build: { rollupOptions: { input: {
      index: resolve(__dirname, 'src/renderer/index.html'),
      pet: resolve(__dirname, 'src/renderer/pet.html'),
      desktopChat: resolve(__dirname, 'src/renderer/desktop-chat.html'),
      petNewsReport: resolve(__dirname, 'src/renderer/pet-news-report.html'),
    } } },
  },
})

import { createRoot } from 'react-dom/client'

const root = document.getElementById('root')
if (!root) throw new Error('Renderer root not found')

createRoot(root).render(
  <main>
    <h1>皮一下</h1>
    <p>桌宠项目正在建设中。</p>
  </main>,
)

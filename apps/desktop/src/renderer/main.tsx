import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './styles/settings.css'

const container = document.getElementById('root')
if (!container) throw new Error('Renderer root not found')
const root = createRoot(container)

// 开发时用 ?sheet=spring|summer|autumn|winter 查看角色帧表。
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('sheet')) {
  void Promise.all([import('./app/dev/CharacterSheet'), import('./scene/moss')]).then(
    ([{ CharacterSheet }, { createMossCharacter }]) => {
      root.render(<CharacterSheet character={createMossCharacter()} />)
    },
  )
} else {
  root.render(<App />)
}

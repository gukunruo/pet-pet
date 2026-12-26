import { createRoot } from 'react-dom/client'
import { Pet } from './app/Pet'
import './styles/pet.css'

const root = document.getElementById('root')
if (!root) throw new Error('Renderer root not found')

createRoot(root).render(<Pet />)

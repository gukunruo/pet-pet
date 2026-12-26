// Standalone dev server for the renderer, used to check the lobby in a browser without launching Electron.
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})

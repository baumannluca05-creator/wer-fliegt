import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Dev: Vite auf 5173 (auch im WLAN erreichbar), API + Socket.IO gehen an den Node-Server auf 3000.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
})

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The backend only accepts browser requests from ADMIN_ORIGIN
    // (http://localhost:5173), so always use this port.
    port: 5173,
    strictPort: true,
  },
})

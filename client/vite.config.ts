import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig({
  root: import.meta.dirname,
  plugins: [tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5199,
    strictPort: true,
    proxy: {
      "/api/stream": {
        target: "ws://127.0.0.1:8795",
        ws: true
      },
      "/api": {
        target: "http://127.0.0.1:8795"
      },
      "/mcp": {
        target: "http://127.0.0.1:8795"
      }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
})

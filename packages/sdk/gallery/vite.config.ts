import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

/**
 * The gallery alone, for working on the components: `pnpm --filter @daive/sdk gallery`.
 * Give it a free port of your own: `-- --port <port>`.
 */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", strictPort: true },
  build: { outDir: fileURLToPath(new URL("../dist/gallery", import.meta.url)), emptyOutDir: true },
})

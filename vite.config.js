import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFile, mkdir } from 'node:fs/promises'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'clinic-static-routes',
      async closeBundle() {
        for (const route of ['portal', 'doctor', 'privacy', 'terms']) {
          const directory = new URL(`./dist/${route}/`, import.meta.url)
          await mkdir(directory, { recursive: true })
          await copyFile(new URL('./dist/index.html', import.meta.url), new URL('index.html', directory))
        }
      },
    },
  ],
})

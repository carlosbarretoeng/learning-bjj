import react from '@vitejs/plugin-react'
import { readFile, writeFile } from 'node:fs/promises'
import { defineConfig, type Plugin } from 'vite'
import { formatFrames, validFrames } from './src/animation/editor'

/** Development only: lets the pose editor's save button write into the project. */
function savePoses(): Plugin {
  const file = new URL('./src/animation/upa.json', import.meta.url)
  return {
    name: 'save-poses',
    apply: 'serve',
    // Saving must not reload the editor that is doing it.
    handleHotUpdate: ({ file: changed }) => (changed.endsWith('/animation/upa.json') ? [] : undefined),
    configureServer(server) {
      server.middlewares.use('/__poses/upa', async (req, res) => {
        const reply = (status: number) => {
          res.statusCode = status
          res.end()
        }
        // Requiring JSON keeps other websites from posting here through the browser.
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400)
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 100_000) return reply(413)
        }
        try {
          const data: unknown = JSON.parse(body)
          const current = JSON.parse(await readFile(file, 'utf8')) as { tween?: boolean }[]
          if (!validFrames(data, current.filter((f) => !f.tween).length)) return reply(400)
          await writeFile(file, formatFrames(data))
          reply(204)
        } catch {
          reply(500)
        }
      })
    },
  }
}

export default defineConfig({ plugins: [react(), savePoses()] })

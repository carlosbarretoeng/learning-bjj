import react from '@vitejs/plugin-react'
import { writeFile } from 'node:fs/promises'
import { defineConfig, type Plugin } from 'vite'
import { formatTechnique, validTechnique } from './src/animation/editor'
import { CATALOG } from './src/catalog/catalog'

/** Development only: lets the editor's save button write into the project. */
function savePoses(): Plugin {
  const ids: string[] = Object.values(CATALOG).flat()
  return {
    name: 'save-poses',
    apply: 'serve',
    // Saving must not reload the editor that is doing it.
    hotUpdate: ({ file }) => (file.includes('/animation/techniques/') ? [] : undefined),
    configureServer(server) {
      server.middlewares.use('/__poses', async (req, res) => {
        const reply = (status: number) => {
          res.statusCode = status
          res.end()
        }
        // Only catalogued names, so the request cannot choose where to write.
        const id = ids.find((known) => req.url === `/${known}`)
        // Requiring JSON keeps other websites from posting here through the browser.
        if (!id || req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(400)
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 500_000) return reply(413)
        }
        try {
          const data: unknown = JSON.parse(body)
          if (!validTechnique(data)) return reply(400)
          await writeFile(new URL(`./src/animation/techniques/${id}.json`, import.meta.url), formatTechnique(data))
          reply(204)
        } catch {
          reply(500)
        }
      })
    },
  }
}

export default defineConfig({ plugins: [react(), savePoses()] })

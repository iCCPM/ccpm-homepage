import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const globeDir = path.resolve(rootDir, 'global-nuclear-globe')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
}

function serveNuclearGlobe(): Plugin {
  const middleware = (
    req: { url?: string },
    res: {
      statusCode: number
      setHeader: (k: string, v: string) => void
      end: (b?: Buffer | string) => void
    },
    next: () => void,
  ) => {
    const raw = req.url || ''
    const pathname = decodeURIComponent((raw.split('?')[0] || '').split('#')[0] || '')
    if (pathname !== '/global-nuclear-globe' && !pathname.startsWith('/global-nuclear-globe/')) {
      next()
      return
    }
    let rel = pathname.slice('/global-nuclear-globe'.length)
    if (!rel || rel === '/') rel = '/index.html'
    const file = path.normalize(path.join(globeDir, rel))
    const allowed = globeDir.endsWith(path.sep) ? globeDir : globeDir + path.sep
    if (file !== globeDir && !file.startsWith(allowed)) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        next()
        return
      }
      const ext = path.extname(file).toLowerCase()
      res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
      res.end(buf)
    })
  }

  return {
    name: 'serve-nuclear-globe',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
    closeBundle() {
      const distGlobe = path.resolve(rootDir, 'dist/global-nuclear-globe')
      fs.mkdirSync(distGlobe, { recursive: true })
      for (const name of fs.readdirSync(globeDir)) {
        const from = path.join(globeDir, name)
        if (fs.statSync(from).isFile()) {
          fs.copyFileSync(from, path.join(distGlobe, name))
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), serveNuclearGlobe()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
    fs: {
      allow: [rootDir],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
})

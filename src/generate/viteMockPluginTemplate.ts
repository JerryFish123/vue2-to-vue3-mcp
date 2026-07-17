/**
 * Vite 开发服务器挂载原 mock/api-server（Express 风格路由）。
 * 由 scaffold 写入目标工程根目录 vite-plugin-mock-api.ts。
 */
export const VITE_MOCK_PLUGIN_SOURCE = `import type { Connect, Plugin } from 'vite'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

type Handler = (req: any, res: any, next?: Function) => void | Promise<void>

function pathToRegex(routePath: string): { re: RegExp; keys: string[] } {
  const keys: string[] = []
  const reStr = routePath
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1))
        return '([^/]+)'
      }
      return seg.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')
    })
    .join('/')
  return { re: new RegExp('^' + reStr + '$'), keys }
}
// note: generated file escapes regex metacharacters for static path segments

function parseQuery(url: string): Record<string, string> {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1) : ''
  const out: Record<string, string> = {}
  if (!q) return out
  for (const part of q.split('&')) {
    if (!part) continue
    const [k, ...rest] = part.split('=')
    out[decodeURIComponent(k)] = decodeURIComponent(rest.join('=') || '')
  }
  return out
}

function createMockApp(middlewares: Connect.Server) {
  const routes: Array<{ method: string; path: string; handler: Handler; re: RegExp; keys: string[] }> = []

  function add(method: string, routePath: string, handler: Handler) {
    const { re, keys } = pathToRegex(routePath)
    routes.push({ method: method.toUpperCase(), path: routePath, handler, re, keys })
  }

  const app = {
    get: (p: string, h: Handler) => add('GET', p, h),
    post: (p: string, h: Handler) => add('POST', p, h),
    put: (p: string, h: Handler) => add('PUT', p, h),
    delete: (p: string, h: Handler) => add('DELETE', p, h),
    use: (..._args: unknown[]) => {
      void _args
    },
  }

  middlewares.use(async (req: Connect.IncomingMessage, res: any, next: Connect.NextFunction) => {
    const method = (req.method || 'GET').toUpperCase()
    const full = req.url || ''
    const pathname = full.split('?')[0]
    const hit = routes.find((r) => r.method === method && r.re.test(pathname))
    if (!hit) return next()

    const m = pathname.match(hit.re)
    const params: Record<string, string> = {}
    if (m) {
      hit.keys.forEach((k, i) => {
        params[k] = decodeURIComponent(m[i + 1] || '')
      })
    }

    const reqAny = req as any
    reqAny.params = params
    reqAny.query = parseQuery(full)

    if (!res.json) {
      res.json = (body: unknown) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(body))
      }
    }
    if (!res.status) {
      res.status = (code: number) => {
        res.statusCode = code
        return res
      }
    }

    try {
      await hit.handler(reqAny, res)
    } catch (err) {
      next(err as Error)
    }
  })

  return app
}

export function viteMockApiPlugin(): Plugin {
  return {
    name: 'v2v3-mock-api',
    configureServer(server) {
      try {
        const mockPath = path.resolve(__dirname, 'mock/api-server.js')
        const { mountMockApi } = require(mockPath)
        const app = createMockApp(server.middlewares)
        mountMockApi(app)
        // eslint-disable-next-line no-console
        console.log('[v2v3] mock API mounted at /api/*')
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[v2v3] mock API not mounted:', err)
      }
    },
  }
}
`;

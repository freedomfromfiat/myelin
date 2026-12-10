import express, { type RequestHandler } from 'express'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { registerPublicPages } from './public-pages.ts'
import { makeServer } from './mcp.ts'
import { installOAuth, grantValid } from './oauth.ts'
import { diskVault, eventService } from './events.ts'
import { type Actor, type Store } from './store.ts'
export function httpApp(store: Store, origin = process.env.MYELIN_PUBLIC_ORIGIN) {
  const app = express()
  app.disable('x-powered-by')
  const events = eventService(store, diskVault())
  let since = 0,
    count = 0
  app.use((req, res, next) => {
    if (Date.now() - since >= 60000) {
      since = Date.now()
      count = 0
    }
    if (++count > 360) {
      res.status(429).set('Retry-After', '60').end()
      return
    }
    res.set('X-Content-Type-Options', 'nosniff')
    if (
      req.path.includes('/mcp') &&
      req.headers.origin &&
      ![origin, 'https://chatgpt.com'].includes(req.headers.origin)
    ) {
      res.sendStatus(403)
      return
    }
    next()
  })
  registerPublicPages(app)
  app.get('/health', (_, res) => {
    res.json({ product: 'Myelin', upstream: 'synthetic' })
  })
  const parse = express.json({ limit: '64kb', strict: true })
  function endpoint(actor: Actor): RequestHandler {
    return async (req, res) => {
      const grant = actor === 'operator' ? String(req.auth?.extra?.grantId) : ''
      if (actor === 'operator' && !grantValid(store, grant)) {
        res.sendStatus(403)
        return
      }
      const handler = createMcpHandler(() =>
        makeServer(store, actor, actor === 'operator' ? { events, grant, origin } : {}),
      )
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers))
        if (
          v !== undefined &&
          !['authorization', 'cookie', 'content-length', 'transfer-encoding'].includes(k)
        )
          headers.set(k, Array.isArray(v) ? v.join(',') : v)
      const abort = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) abort.abort()
      })
      const request = new Request(new URL(req.path, origin || 'http://127.0.0.1'), {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body),
        signal: abort.signal,
      })
      const response = await handler.fetch(request, { parsedBody: req.body })
      res.status(response.status)
      response.headers.forEach((v, k) => res.set(k, v))
      // These finite RPC responses contain an MCP result or an error. GET streaming is unsupported.
      res.send(Buffer.from(await response.arrayBuffer()))
    }
  }
  app.post('/mcp', parse, endpoint('demo'))
  const onlyPost: RequestHandler = (_req, res) => {
    res.status(405).set('Allow', 'POST').end()
  }
  app.all('/mcp', onlyPost)
  if (origin) {
    const auth = installOAuth(app, store, origin)
    app.post('/operator/mcp', auth, parse, endpoint('operator'))
    app.all('/operator/mcp', auth, onlyPost)
  }
  app.use((_req, res) => {
    res.sendStatus(404)
  })
  app.use(((err: Error & { status?: number }, _req, res, _next) => {
    res.status(err.status || 500).json({ error: 'request_rejected' })
  }) as express.ErrorRequestHandler)
  return { app, events }
}

import express from 'express'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { Store, insist, hash } from '../src/store.ts'
import { approveLocally, commit, terms } from '../src/approval.ts'
import { connect } from './client.ts'
import { panelUri } from '../src/panel.ts'
const random = () => randomBytes(32).toString('base64url')
const escape = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (t) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t]!,
  )
export async function startConsole(db?: string, port = 4318) {
  const s = new Store(db),
    app = express()
  app.disable('x-powered-by')
  let bootstrap = random(),
    session = '',
    origin = ''
  const forms = new Map<string, { id: string; digest: string; expires: number }>()
  const bootstrapExpires = Date.now() + 300000
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server))
    server.once('error', reject)
  })
  const addr = server.address()
  insist(addr && typeof addr !== 'string', 'console_listener')
  origin = 'http://127.0.0.1:' + addr.port
  const client = await connect({ db, reviewOrigin: origin })
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    })
    if (
      req.get('host') !== new URL(origin).host ||
      (req.method === 'POST' && req.get('origin') !== origin)
    ) {
      res.sendStatus(403)
      return
    }
    next()
  })
  app.use(express.json({ limit: '8kb' }))
  app.get('/', (_, res) =>
    res
      .type('html')
      .send(
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Myelin · Local operator</title><style>*{box-sizing:border-box}body{margin:0;background:#101616;color:#b6c9c2;font:12px system-ui}header{display:flex;justify-content:space-between;padding:7px 18px;background:#1b2422;border-bottom:1px solid #334340}iframe#panel{display:block;width:100%;height:calc(100vh - 30px);border:0}dialog{background:#172020;color:#f4f2e9;border:1px solid #445854;border-radius:12px;width:min(590px,95vw);padding:12px}dialog::backdrop{background:#0008}dialog iframe{display:block;border:0;width:100%;height:65vh}button{color:inherit;background:#26352e;border:1px solid #668579;border-radius:5px;padding:6px 10px}</style><header><span>MCP Apps reference host · local operator</span><span id="status">Connecting…</span></header><iframe title="Myelin capability review" id="panel" sandbox="allow-scripts"></iframe><dialog><iframe title="Operator approval" id="approval"></iframe><button id="close">Return to panel</button></dialog><script type="module" src="/host.js"></script></html>`,
      ),
  )
  app.get('/favicon.ico', (_, res) => {
    res.status(204).end()
  })
  app.get('/host.js', (_, res) =>
    res.sendFile(resolve('.myelin/dist/host.js'), { dotfiles: 'allow' }),
  )
  app.post('/session', (req, res) => {
    if (!bootstrap || Date.now() > bootstrapExpires || req.body.nonce !== bootstrap) {
      res.sendStatus(403)
      return
    }
    bootstrap = ''
    session = random()
    res.cookie('myelin_local', session, { httpOnly: true, sameSite: 'strict', path: '/' })
    res.json({ connected: true })
  })
  app.use((req, res, next) => {
    if (!session || !(req.get('cookie') || '').split(/;\s*/).includes('myelin_local=' + session)) {
      res.sendStatus(403)
      return
    }
    next()
  })
  app.get('/resource', async (_, res) => {
    const resource = await client.client.readResource({ uri: panelUri })
    const item = resource.contents[0]
    insist('text' in item, 'panel_resource_must_be_text')
    res.type('html').send(item.text)
  })
  const visible = new Set([
    'open_myelin',
    'inspect_workspace',
    'run_capability',
    'preview_change',
    'get_execution_receipt',
  ])
  app.post('/tool', async (req, res) => {
    if (!visible.has(req.body.name)) {
      res.sendStatus(403)
      return
    }
    const result = await client.client.callTool({
      name: req.body.name,
      arguments: req.body.arguments || {},
    })
    res.json(result)
  })
  const page = (body: string) =>
    '<meta charset="utf-8"><style>body{background:#172020;color:#f4f2e9;font:15px/1.5 system-ui;padding:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#a4dfcd}button{background:#a5e2d3;border:0;border-radius:5px;padding:10px;cursor:pointer}</style>' +
    body
  app.get('/review/:id', (req, res) => {
    try {
      const { d } = terms(s, 'operator', req.params.id),
        nonce = random()
      forms.set(nonce, { id: req.params.id, digest: hash(d), expires: Date.now() + 120000 })
      res
        .type('html')
        .send(
          page(
            '<h2>Approve ' +
              escape(d.action.replaceAll('_', ' ')) +
              '</h2><p>Local operator authorization</p><pre>' +
              escape(JSON.stringify(d, null, 2)) +
              '</pre><form method="post"><input type="hidden" name="nonce" value="' +
              nonce +
              '"><button>Approve and apply change</button></form>',
          ),
        )
    } catch {
      res.status(403).send('Approval unavailable')
    }
  })
  app.post('/review/:id', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
    const f = forms.get(String(req.body.nonce))
    forms.delete(String(req.body.nonce))
    try {
      insist(f && f.id === req.params.id && f.expires > Date.now(), 'invalid_review')
      const { d } = terms(s, 'operator', f.id)
      approveLocally(s, f.id, f.digest)
      const outcome = commit(s, 'operator', f.id, d.action)
      res
        .type('html')
        .send(
          page(
            '<h2>Change recorded</h2><pre>' +
              escape(JSON.stringify(outcome, null, 2)) +
              '</pre><p>Return to the panel and refresh evidence.</p>',
          ),
        )
    } catch {
      res.status(403).send('Stale or unauthorized change')
    }
  })
  app.use(((err: Error, _req, res, _next) => {
    res.status(400).json({ error: 'console_request_failed' })
  }) as express.ErrorRequestHandler)
  return {
    origin,
    bootstrapUrl: origin + '/#' + bootstrap,
    close: async () => {
      await client.close()
      await new Promise<void>((r) => server.close(() => r()))
      s.db.close()
    },
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const c = await startConsole()
  const browserCommand = process.platform === 'darwin' ? 'open' : 'xdg-open'
  spawn(browserCommand, [c.bootstrapUrl], { stdio: 'ignore' }).unref()
  console.log('Local operator console opened in your browser. Use Ctrl+C to stop.')
}

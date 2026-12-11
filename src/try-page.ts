import express, { type Express } from 'express'
import { randomUUID } from 'node:crypto'
import { inspectCapability, reusable, run, type Receipt } from './capabilities.ts'
import { escapeHtml as h } from './review-page.ts'
import { elapsed, operation, outcome, recovery } from './experience.ts'
import { registerTour, hasTour } from './tour.ts'
import { Stop, type Store } from './store.ts'
const builds = ['B-104', 'B-103', 'B-106']
function page(body: string) {
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Investigate a build · Myelin</title><style>html{color-scheme:dark}body{margin:0;background:#101716;color:#f5f3ea;font:1rem/1.55 system-ui}main{max-width:40rem;margin:5vh auto;padding:1.25rem}h1{font-size:clamp(2.2rem,6vw,3.6rem);line-height:1.04;letter-spacing:-.055em}h2{letter-spacing:-.035em}a,summary{color:#a4e6cc}label,small{display:block}button,select{font:inherit;padding:.65rem;border-radius:.4rem;margin:.3rem .3rem .3rem 0}button{font-weight:700;background:#a4e6cc;color:#13291f}section{border-left:3px solid #a4e6cc;padding:.3rem 1rem;background:#182320}section.warn{border-color:#f2cb8c}section.bad{border-color:#ffb2a7}summary{min-height:44px;cursor:pointer}code{overflow-wrap:anywhere}a:focus-visible,button:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid #a4e6cc;outline-offset:3px}footer{margin:2rem 0}</style><main><a href="/showcase">Myelin</a> · Synthetic CI<h1>Investigate a failed build.</h1>' +
    body +
    '<footer><a href="/showcase#demo">Watch the original investigation</a> · <a href="/privacy">Privacy</a></footer></main></html>'
  )
}
export function registerTry(app: Express, s: Store, origin?: string) {
  app.use('/try', (_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    })
    next()
  })
  function form(selected: string) {
    const k = reusable(s),
      c = inspectCapability(s, 'demo', k)
    return (
      '<p>This is the running Myelin worker. Version ' +
      k.version +
      ' passed ' +
      (c.validation?.cases.filter((t) => t.passed).length ?? 0) +
      ' independent checks. Choose a build to see what the approved procedure does with current records.</p><form method="post" action="/try"><label for="build">Synthetic build</label><select name="buildId" id="build">' +
      builds
        .map(
          (b, i) =>
            '<option ' +
            (b === selected ? 'selected' : '') +
            ' value="' +
            b +
            '">' +
            b +
            ' · ' +
            ['Familiar failure', 'Unfamiliar failure', 'Restricted repository'][i] +
            '</option>',
        )
        .join('') +
      '</select><input type="hidden" name="eventId" value="' +
      randomUUID() +
      '"><input type="hidden" name="version" value="' +
      k.version +
      '"><button>Run investigation</button></form><small>Each run reads synthetic records and saves an execution record. Public visitors can use the demo without pairing.</small>' +
      (hasTour() ? '<p><a href="/try/watch">Watch the procedure learn and run</a></p>' : '')
    )
  }
  function renderForm(selected = 'B-104') {
    try {
      return form(selected)
    } catch (e) {
      if (!(e instanceof Stop)) throw e
      return '<p>A procedure is currently unavailable for public use. You can still watch the recorded demonstration.</p>'
    }
  }
  registerTour(app)
  app.get('/try', (_req, res) => res.type('html').send(page(renderForm())))
  app.post('/try', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    const localHost = '127.0.0.1:' + req.socket.localPort
    const local = req.get('host') === localHost && req.get('origin') === 'http://' + localHost
    if (!local && (!origin || req.get('origin') !== origin)) {
      res
        .status(403)
        .type('html')
        .send(page('<p>Open the live example on Myelin to run an investigation.</p>'))
      return
    }
    const { buildId, eventId, version } = req.body ?? {}
    if (
      !builds.includes(buildId) ||
      typeof eventId !== 'string' ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(eventId) ||
      typeof version !== 'string' ||
      !/^\d{1,8}$/.test(version)
    ) {
      res
        .status(400)
        .type('html')
        .send(
          page(
            '<p>The request could not be read. Choose a build and try again.</p>' + renderForm(),
          ),
        )
      return
    }
    let r: Receipt
    try {
      const k = reusable(s)
      if (k.version !== Number(version)) throw new Stop('DENIED', 'scope_or_version_changed')
      inspectCapability(s, 'demo', k)
      r = await run(s, 'demo', k, buildId, 'web-' + eventId)
    } catch (e) {
      if (!(e instanceof Stop)) throw e
      res
        .status(e.status === 'DENIED' ? 403 : 409)
        .type('html')
        .send(page('<p>' + h(recovery(e.message)) + '</p>' + renderForm(buildId)))
      return
    }
    const o = outcome(r)
    const steps = r.steps
      .map((step) => '<li>' + h(operation[step.op] ?? step.op) + '</li>')
      .join('')
    const body =
      '<section class="' +
      o.tone +
      '"><h2>' +
      h(o.label) +
      '</h2><p>' +
      h(o.summary) +
      '</p><p>' +
      r.workerModelCalls +
      ' additional AI calls inside the worker · ' +
      h(elapsed(r.ms)) +
      ' worker time.</p><details><summary>View the execution record</summary><p>Build ' +
      h(r.buildId) +
      ' · version ' +
      r.version +
      ' · ' +
      r.toolCalls +
      ' tool reads</p>' +
      (steps ? '<ol>' + steps + '</ol>' : '') +
      '<code>' +
      h(r.executionId) +
      '</code></details></section>'
    res.type('html').send(page(body + renderForm(buildId)))
  })
}

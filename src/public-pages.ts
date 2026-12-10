import type { Express } from 'express'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const asset = (name: string) => fileURLToPath(new URL('../' + name, import.meta.url))
const sections = {
  '/privacy': {
    title: 'Demo privacy',
    lead: 'Data used by this preview',
    body: 'The upstream repositories, builds, logs and incidents are synthetic. Myelin stores validated tool arguments, results, trace identifiers, execution receipts, approval records and timing in local SQLite. The operator connection stores time-limited OAuth grants and hashed bearer tokens. Webhook signing secrets are encrypted on disk. Enter only fixture identifiers and demo data.',
    note: 'The compiler sends selected structured observations to the OpenAI Responses API with application storage disabled. Sol and Astra benchmark sessions use the same synthetic tools. API response IDs and usage totals are retained for measurement. The HTTPS tunnel forwards requests to the local server. Ask the operator who supplied this demo connection to revoke access or remove local demo records.',
  },
  '/terms': {
    title: 'Demo terms',
    lead: 'Evaluating Myelin',
    body: 'Use this preview to investigate the supplied synthetic CI builds, inspect generated workflows and evaluate the recorded results. Local or paired operators can approve synthetic state changes. Each approval applies to the version, scope and exact action displayed.',
    note: 'This hackathon preview runs on a temporary endpoint. Its availability depends on the local server and tunnel. Benchmark results describe the included fixtures and model runs. Use of ChatGPT and the OpenAI API is subject to the terms of those services.',
  },
} as const
export function registerPublicPages(app: Express) {
  app.get('/', (_req, res) => res.redirect(302, '/showcase'))
  app.get('/showcase', (_req, res) => {
    res.set({
      'Content-Security-Policy': "default-src 'none'; script-src 'sha256-KBjSTs5FJuhXsGdZxqaj13tKSwsxWfkkeEqXaYXjciA='; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    }).sendFile(asset('showcase/index.html'))
  })
  app.get('/showcase/demo.mp4', (_req, res) => {
    const latest = asset('submission/myelin-launch.mp4')
    res.type('video/mp4').set('Cache-Control', 'no-cache').sendFile(existsSync(latest) ? latest : asset('submission/myelin-demo.mp4'))
  })
  app.get('/showcase/captions.vtt', (_req, res) => {
    const launch = existsSync(asset('submission/myelin-launch.mp4'))
    res.type('text/vtt').sendFile(asset(launch ? 'submission/myelin-launch.vtt' : 'submission/myelin-demo.vtt'))
  })
  for (const [route, p] of Object.entries(sections)) {
    app.get(route, (_req, res) => {
      res.set({
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        'Referrer-Policy': 'same-origin',
      })
      res
        .type('html')
        .send(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
            p.title +
            ' · Myelin</title><style>body{margin:0;background:#111817;color:#f4f3ec;font:17px/1.65 system-ui}main{max-width:43rem;margin:10vh auto;padding:1.6rem}small{color:#8fded0;letter-spacing:.12em}h1{font-size:3rem;letter-spacing:-.055em;line-height:1.05}h2{font-size:1.25rem}a{color:#9eddd4}nav{border-top:1px solid #3a4b45;padding-top:1rem;display:flex;gap:1rem}</style><main><small>MYELIN · SYNTHETIC CI</small><h1>' +
            p.title +
            '</h1><h2>' +
            p.lead +
            '</h2><p>' +
            p.body +
            '</p><p>' +
            p.note +
            '</p><nav><a href="/">Myelin</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></main></html>',
        )
    })
  }
}

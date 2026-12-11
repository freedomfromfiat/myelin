import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Express } from 'express'
const file = (name: string) => fileURLToPath(new URL('../submission/' + name, import.meta.url))
export const hasTour = () => existsSync(file('myelin-product-tour.mp4'))
export function registerTour(app: Express) {
  app.get('/try/watch', (_req, res) => {
    if (!hasTour()) {
      res.redirect(302, '/showcase#demo')
      return
    }
    res
      .set({
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        'Referrer-Policy': 'same-origin',
      })
      .type('html')
      .send(
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Watch a build investigation · Myelin</title><style>body{max-width:54rem;margin:2rem auto;padding:0 1rem;background:#101716;color:#f5f3ea;font:1rem/1.5 system-ui}a{color:#a4e6cc}video{width:100%;height:auto}h1{line-height:1.1}</style><main><a href="/try">Try a live investigation</a><h1>How one investigation became reusable.</h1><p>A genuine ChatGPT investigation and its saved program, reopened in the local MCP Apps reference host. The tests, approval and three runs shown here took place in an isolated synthetic workspace. This tour is captioned and silent.</p><video controls playsinline preload="metadata" aria-label="Captioned Myelin product tour"><source src="/try/walkthrough.mp4" type="video/mp4"><track default kind="captions" srclang="en" label="English" src="/try/walkthrough.vtt"></video><p><a href="/try/walkthrough.vtt">Read the timed captions</a> · <a href="/showcase#demo">Watch the narrated launch film</a></p></main></html>',
      )
  })
  for (const [extension, mime] of [
    ['mp4', 'video/mp4'],
    ['vtt', 'text/vtt'],
  ]) {
    app.get('/try/walkthrough.' + extension, (_req, res) =>
      res.type(mime).sendFile(file('myelin-product-tour.' + extension)),
    )
  }
}

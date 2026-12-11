import { chromium } from 'playwright-core'
import { createHash, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { httpApp } from '../src/http.ts'
import { Store } from '../src/store.ts'
import { pairing } from '../src/oauth.ts'

const issuer = 'https://myelin.test'
const redirect = 'https://chatgpt.com/connector/oauth/myelin-browser-fixture'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
})
async function verify(legacy: boolean) {
  const s = new Store(':memory:'),
    { app } = httpApp(s, issuer)
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const v = app.listen(0, '127.0.0.1', () => resolve(v))
    v.once('error', reject)
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port
  const context = await browser.newContext(),
    page = await context.newPage()
  let code = '',
    browserCspBlock = false
  try {
    await context.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url())
      if (url.origin + url.pathname === redirect) {
        assert.equal(url.searchParams.get('state'), 'local-browser-fixture')
        code = url.searchParams.get('code') || ''
        return route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<h1>Local callback receiver</h1>',
        })
      }
      if (url.origin !== issuer) return route.abort()
      const headers = await req.allHeaders()
      for (const key of ['host', 'content-length', 'accept-encoding']) delete headers[key]
      const res = await fetch(base + url.pathname + url.search, {
        method: req.method(),
        headers,
        body: req.postData() ?? undefined,
        redirect: 'manual',
      })
      const out = Object.fromEntries(res.headers)
      delete out['content-length']
      delete out['content-encoding']
      if (legacy && url.pathname === '/authorize')
        out['content-security-policy'] = out['content-security-policy'].replace(
          "form-action 'self' https://chatgpt.com",
          "form-action 'self'",
        )
      return route.fulfill({
        status: res.status,
        headers: out,
        body: Buffer.from(await res.arrayBuffer()),
      })
    })
    page.on('console', (msg) => {
      if (/form-action|Content Security Policy/i.test(msg.text())) browserCspBlock = true
    })
    await page.exposeFunction('myelinCspBlocked', () => {
      browserCspBlock = true
    })
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (e) => {
        if (e.violatedDirective === 'form-action')
          (window as unknown as { myelinCspBlocked: () => void }).myelinCspBlocked()
      }),
    )
    const reg = await fetch(base + '/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Local browser QA',
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
      }),
    })
    assert.equal(reg.status, 201)
    const { client_id } = await reg.json(),
      verifier = randomBytes(48).toString('base64url'),
      resource = issuer + '/operator/mcp'
    const params = new URLSearchParams({
      client_id,
      redirect_uri: redirect,
      response_type: 'code',
      resource,
      scope: 'myelin:operator',
      state: 'local-browser-fixture',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    })
    await page.goto(issuer + '/authorize?' + params)
    if(!legacy) {
      await page.getByLabel('Pairing code').fill('invalid-demo-code')
      await page.getByRole('button',{name:'Authorize ChatGPT'}).click()
      await page.getByRole('heading',{name:'Try another pairing code'}).waitFor()
      assert.equal(s.one('SELECT count(*) AS n FROM oauth_grants')?.n,0)
    }
    await page.getByLabel('Pairing code').fill(pairing(s))
    await page.getByRole('button', { name: 'Authorize ChatGPT' }).click()
    if (!legacy)
      await page
        .getByRole('heading', { name: 'Local callback receiver' })
        .waitFor({ timeout: 5000 })
    else await page.waitForTimeout(500)
    const consentRecorded = s.one('SELECT count(*) AS n FROM oauth_grants')?.n === 1
    assert.ok(consentRecorded)
    let tokenStatus: number | null = null
    if (code) {
      const token = await fetch(base + '/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id,
          code,
          code_verifier: verifier,
          redirect_uri: redirect,
          grant_type: 'authorization_code',
          resource,
        }),
      })
      tokenStatus = token.status
    }
    return { sameFlowRetry:!legacy, consentRecorded, callbackReached: !!code, browserCspBlock, tokenStatus }
  } finally {
    await context.close()
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    s.db.close()
  }
}
try {
  const previous = await verify(true),
    current = await verify(false)
  assert.equal(previous.callbackReached, false)
  assert.ok(previous.browserCspBlock)
  assert.equal(current.callbackReached, true)
  assert.equal(current.tokenStatus, 200)
  const proof = {
    at: new Date().toISOString(),
    surface:
      'Isolated Chrome profile with intercepted local OAuth callback and external DNS disabled',
    previous,
    current,
  }
  writeFileSync('evidence/experience/oauth-browser.json', JSON.stringify(proof, null, 2) + '\n')
  console.log(JSON.stringify(proof))
} finally {
  await browser.close()
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { httpApp } from '../src/http.ts'
import { Store } from '../src/store.ts'
import { prepare } from '../scripts/replay.ts'
import { pairing } from '../src/oauth.ts'
import { connect } from '../scripts/client.ts'
const issuer = 'https://myelin.example',
  audience = issuer + '/operator/mcp'
async function server() {
  const s = new Store(':memory:')
  await prepare(s, 'triage')
  const { app } = httpApp(s, issuer)
  assert.equal(app.get('trust proxy'), 'loopback')
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
    listener.once('error', reject)
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port
  return {
    s,
    base,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((r) => server.close(() => r()))
      s.db.close()
    },
  }
}
async function login(s: Store, base: string) {
  const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
  const reg = await fetch(base + '/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      client_name: 'Myelin protocol test',
    }),
  })
  assert.equal(reg.status, 201)
  const { client_id } = await reg.json()
  const verifier = randomBytes(48).toString('base64url')
  const query = new URLSearchParams({
    client_id,
    response_type: 'code',
    redirect_uri: redirect,
    scope: 'myelin:operator',
    state: 'return-state',
    resource: audience,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  const page = await fetch(base + '/authorize?' + query)
  assert.equal(page.status, 200)
  const flow = (await page.text()).match(/name="flow" value="([^"]+)"/)![1],
    cookie = page.headers.get('set-cookie')!.split(';')[0]
  const denied = await fetch(base + '/link', {
    method: 'POST',
    headers: { origin: issuer, cookie },
    body: new URLSearchParams({ flow, code: 'invalid' }),
    redirect: 'manual',
  })
  assert.equal(denied.status, 403)
  const consent = await fetch(base + '/link', {
    method: 'POST',
    headers: { origin: issuer, cookie },
    body: new URLSearchParams({ flow, code: pairing(s) }),
    redirect: 'manual',
  })
  assert.equal(consent.status, 303)
  const back = new URL(consent.headers.get('location')!)
  assert.equal(back.searchParams.get('state'), 'return-state')
  const body = {
    client_id,
    code: back.searchParams.get('code')!,
    grant_type: 'authorization_code',
    redirect_uri: redirect,
    resource: audience,
    code_verifier: verifier,
  }
  const exchange = (overrides: Record<string, string> = {}) =>
    fetch(base + '/token', { method: 'POST', body: new URLSearchParams({ ...body, ...overrides }) })
  assert.equal((await exchange({ code_verifier: 'invalid' })).status, 400)
  assert.equal((await exchange({ resource: 'https://other.example/mcp' })).status, 400)
  const good = await exchange()
  assert.equal(good.status, 200)
  const tokens = await good.json()
  assert.equal((await exchange()).status, 400)
  return { client_id, tokens, session: consent.headers.get('set-cookie')!.split(';')[0] }
}
function rpc(base: string, path: string, method: string, params: unknown, token?: string) {
  return fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}
async function packet(r: Response) {
  const body = await r.text()
  return JSON.parse(
    body.startsWith('event:') || body.includes('\ndata:')
      ? body
          .split('\n')
          .find((x) => x.startsWith('data:'))!
          .slice(5)
      : body,
  )
}
test('real HTTP clients initialize, negotiate MCP 2026, call tools, and read the thread panel resource', async () => {
  const h = await server()
  try {
    const c = await connect({ url: h.base + '/mcp' })
    try {
      const list = await c.list()
      assert.ok(list.find((t) => t.name === 'open_myelin')?._meta?.['openai/ui'])
      assert.ok(!list.some((t) => t.name === 'compile_capability'))
      assert.deepEqual(list.find((t) => t.name === 'read_build')?._meta?.securitySchemes, [
        { type: 'noauth' },
      ])
      const r = await c.call('run_capability', {
        capabilityId: 'cap_triage',
        version: 1,
        buildId: 'B-105',
      })
      assert.equal(r.result.incidentId, 'I-71')
      assert.equal(
        (await c.call('get_execution_receipt', { executionId: r.executionId })).executionId,
        r.executionId,
      )
      const panel = await c.client.readResource({ uri: 'ui://myelin/capability-review-v1' })
      assert.equal(panel.contents[0].mimeType, 'text/html;profile=mcp-app')
      const invalid = await c.client.callTool({
        name: 'run_capability',
        arguments: { capabilityId: 'cap_triage', version: 1, buildId: 'B-105', actor: 'operator' },
      })
      assert.equal(invalid.isError, true)
    } finally {
      await c.close()
    }
    const modern = new Client(
      { name: 'myelin-mcp-2026-test', version: '1.0.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    )
    try {
      await modern.connect(new StreamableHTTPClientTransport(new URL(h.base + '/mcp')))
      assert.ok((await modern.listTools()).tools.some((t) => t.name === 'read_build'))
    } finally {
      await modern.close()
    }
  } finally {
    await h.close()
  }
})
test('OAuth discovery, PKCE, audience validation, explicit approval, event catalog and disconnection', async () => {
  const h = await server()
  try {
    const denied = await rpc(h.base, '/operator/mcp', 'tools/list', {})
    assert.equal(denied.status, 401)
    assert.match(denied.headers.get('www-authenticate')!, /resource_metadata/)
    const unsupported = await fetch(h.base + '/mcp')
    assert.equal(unsupported.status, 405)
    assert.equal(unsupported.headers.get('allow'), 'POST')
    assert.equal(
      h.s.one("SELECT status FROM connection_checks WHERE route='/operator/mcp' ORDER BY seq DESC")
        ?.status,
      401,
    )
    const prm = await (
      await fetch(h.base + '/.well-known/oauth-protected-resource/operator/mcp')
    ).json()
    assert.equal(prm.resource, audience)
    const loginInfo = await login(h.s, h.base),
      access = loginInfo.tokens.access_token
    const modern = new Client(
      { name: 'private-protocol-test', version: '1' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    )
    try {
      let advertised: unknown
      const transport = new StreamableHTTPClientTransport(new URL(h.base + '/operator/mcp'), {
        authProvider: { token: async () => access },
        fetch: async (url, init) => {
          const res = await fetch(url, init)
          if (
            typeof init?.body === 'string' &&
            JSON.parse(init.body).method === 'server/discover'
          ) {
            advertised = (await packet(res.clone())).result.capabilities
          }
          return res
        },
      })
      await modern.connect(transport)
      assert.deepEqual((advertised as { events?: unknown })?.events, {})
      const compiler = (await modern.listTools()).tools.find((t) => t.name === 'compile_capability')
      assert.ok(compiler?.annotations?.openWorldHint)
      assert.deepEqual(compiler._meta?.securitySchemes, [
        { type: 'oauth2', scopes: ['myelin:operator'] },
      ])
    } finally {
      await modern.close()
    }
    const submit = async (name: string, args: unknown) => {
      const p = await packet(
        await rpc(h.base, '/operator/mcp', 'tools/call', { name, arguments: args }, access),
      )
      return p.result
    }
    const guide = await submit('myelin_experiment', { action: 'start' })
    assert.equal(guide.structuredContent.phase, 'investigate')
    assert.equal(guide._meta['myelin/panel'].experiment.traceId, guide.structuredContent.traceId)
    const seen = await submit('read_build', {
      traceId: guide.structuredContent.traceId,
      buildId: guide.structuredContent.buildId,
    })
    assert.equal(seen.structuredContent.fingerprint, 'TS2322')
    const resumed = await submit('open_myelin', { traceId: guide.structuredContent.traceId })
    assert.equal(resumed.structuredContent.source.observations.length, 1)
    assert.equal(
      h.s.one('SELECT count(*) n FROM observations WHERE trace=?', guide.structuredContent.traceId)
        ?.n,
      0,
    )
    const init = await packet(
      await rpc(
        h.base,
        '/operator/mcp',
        'initialize',
        {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'verify', version: '1' },
        },
        access,
      ),
    )
    assert.deepEqual(init.result.capabilities.events, {})
    const list = await packet(await rpc(h.base, '/operator/mcp', 'events/list', {}, access))
    assert.equal(list.result.events[0].name, 'exception.detected')
    const p = (
      await submit('preview_change', {
        capabilityId: 'cap_triage',
        version: 1,
        action: 'scope',
        repositories: ['beacon'],
      })
    ).structuredContent
    assert.equal((await submit('change_scope', { previewId: p.previewId })).isError, true)
    const review = h.base + '/review/' + p.previewId
    assert.equal((await fetch(review)).status, 403)
    const view = await fetch(review, { headers: { cookie: loginInfo.session } })
    assert.equal(view.status, 200)
    const nonce = (await view.text()).match(/name="nonce" type="hidden" value="([^"]+)"/)![1]
    const apply = await fetch(review, {
      method: 'POST',
      headers: { origin: issuer, cookie: loginInfo.session },
      body: new URLSearchParams({ nonce }),
    })
    assert.equal(apply.status, 200)
    const blocked = await submit('run_capability', {
      capabilityId: 'cap_triage',
      version: 1,
      buildId: 'B-104',
    })
    assert.equal(blocked.structuredContent.result.status, 'DENIED')
    const revoked = await fetch(h.base + '/revoke', {
      method: 'POST',
      body: new URLSearchParams({ client_id: loginInfo.client_id, token: access }),
    })
    assert.equal(revoked.status, 200)
    assert.equal((await rpc(h.base, '/operator/mcp', 'tools/list', {}, access)).status, 401)
  } finally {
    await h.close()
  }
})

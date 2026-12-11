import express, { type Express, type Request, type Response } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import {
  mcpAuthRouter,
  getOAuthProtectedResourceMetadataUrl,
} from '@modelcontextprotocol/sdk/server/auth/router.js'
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js'
import type {
  OAuthServerProvider,
  AuthorizationParams,
} from '@modelcontextprotocol/sdk/server/auth/provider.js'
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js'
import {
  InvalidGrantError,
  InvalidClientMetadataError,
  InvalidTokenError,
  InvalidTargetError,
  InvalidScopeError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js'
import { approveLocally, commit, terms } from './approval.ts'
import { withReview } from './trials.ts'
import { reviewBody, appliedBody } from './review-page.ts'
import { diskVault } from './vault.ts'
import { hash, id, insist, type Store } from './store.ts'

const token = () => randomBytes(32).toString('base64url')
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const scope = 'myelin:operator'
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' }
export function authTables(s: Store) {
  s.db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY,record TEXT);
    CREATE TABLE IF NOT EXISTS oauth_flow(id TEXT PRIMARY KEY,nonce TEXT,client TEXT,params TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS oauth_pairs(digest TEXT PRIMARY KEY,expires INTEGER);
    CREATE TABLE IF NOT EXISTS oauth_codes(digest TEXT PRIMARY KEY,client TEXT,params TEXT,expires INTEGER,grant_id TEXT);
    CREATE TABLE IF NOT EXISTS oauth_grants(id TEXT PRIMARY KEY,active INTEGER,expires INTEGER);
    CREATE TABLE IF NOT EXISTS oauth_tokens(digest TEXT PRIMARY KEY,kind TEXT,client TEXT,grant_id TEXT,audience TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS oauth_sessions(digest TEXT PRIMARY KEY,grant_id TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS review_forms(digest TEXT PRIMARY KEY,session TEXT,preview TEXT,terms TEXT,expires INTEGER);
  `)
}
export function pairing(s: Store) {
  authTables(s)
  const code = token()
  s.run('DELETE FROM oauth_pairs WHERE expires<?', Date.now())
  s.run('INSERT INTO oauth_pairs VALUES(?,?)', digest(code), Date.now() + 300000)
  return code
}
export function grantValid(s: Store, grantId: string) {
  return (
    grantId === 'local' ||
    !!s.one(
      'SELECT id FROM oauth_grants WHERE id=? AND active=1 AND expires>?',
      grantId,
      Date.now(),
    )
  )
}
const esc = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (t) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t]!,
  )
function page(res: Response, title: string, body: string, allowChatGptReturn = false) {
  const formDestinations = allowChatGptReturn ? "'self' https://chatgpt.com" : "'self'"
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; form-action " +
      formDestinations +
      "; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
  })
  res
    .type('html')
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
        esc(title) +
        ' · Myelin</title><style>html{color-scheme:dark}body{max-width:39rem;margin:10vh auto;padding:1.5rem;background:#101718;color:#f5f3e9;font:16px/1.55 system-ui}h1{line-height:1.15}code,pre{color:#96e1d9;overflow-wrap:anywhere;white-space:pre-wrap}label,input{display:block}input,button{padding:.75rem;border:1px solid #728684;border-radius:.35rem;margin:.55rem 0}button{background:#b6e8dc;color:#112221;font-weight:650;cursor:pointer}small{color:#b4c6c4}</style><main><small>MYELIN · SYNTHETIC CI</small><h1>' +
        esc(title) +
        '</h1>' +
        body +
        '</main></html>',
    )
}
function pairForm(flow: string, retry = false) {
  return (
    (retry
      ? '<p role="alert">That code was incorrect, expired or already used. Enter a fresh code below.</p>'
      : '') +
    '<p>ChatGPT will be able to read the synthetic builds, record investigations and request new procedures. Generating a program uses the operator’s API budget. Changing permissions or creating incidents requires a separate approval.</p><p>This connection lasts four hours. The operator can revoke it earlier.</p><p>Run <code>npm run operator -- pairing</code> in the Myelin terminal. Enter the single-use code here.</p><form method="post" action="/link"><input type="hidden" name="flow" value="' +
    esc(flow) +
    '"><label>Pairing code<input type="password" name="code" autocomplete="one-time-code" required></label><button>Authorize ChatGPT</button></form>'
  )
}
function cookie(req: Request, name: string) {
  return (
    (req.headers.cookie || '')
      .split(/;\s*/)
      .find((x) => x.startsWith(name + '='))
      ?.slice(name.length + 1) || ''
  )
}
function safeRedirect(uri: string) {
  try {
    const url = new URL(uri)
    return (
      url.origin === 'https://chatgpt.com' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === '/connector_platform_oauth_redirect' ||
        /^\/connector\/oauth\/[A-Za-z0-9_-]{1,180}$/.test(url.pathname))
    )
  } catch {
    return false
  }
}
export function installOAuth(app: Express, s: Store, origin: string) {
  const issuer = new URL(origin)
  insist(issuer.protocol === 'https:' && issuer.origin === origin, 'public_https_origin_required')
  const resource = new URL('/operator/mcp', issuer)
  authTables(s)
  function boundResource(value?: URL) {
    if (value?.href !== resource.href) throw new InvalidTargetError('Incorrect resource')
  }
  const storage = diskVault()
  const clients = {
    getClient(clientId: string) {
      const r = s.one('SELECT record FROM oauth_clients WHERE id=?', clientId)
      if (!r) return undefined
      const record = JSON.parse(r.record)
      if (record.client_secret)
        record.client_secret = storage.open(record.client_secret, 'oauth/' + clientId)
      return record
    },
    registerClient(record: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>) {
      if (
        !['none', 'client_secret_post', 'client_secret_basic'].includes(
          record.token_endpoint_auth_method ?? 'client_secret_post',
        ) ||
        !record.redirect_uris.length ||
        record.redirect_uris.length > 4 ||
        record.redirect_uris.some((u) => !safeRedirect(u))
      )
        throw new InvalidClientMetadataError(
          'Use a ChatGPT HTTPS redirect and supported client authentication',
        )
      const full = record as OAuthClientInformationFull
      s.run(
        'INSERT INTO oauth_clients VALUES(?,?)',
        full.client_id,
        JSON.stringify({
          ...full,
          client_secret: full.client_secret
            ? storage.seal(full.client_secret, 'oauth/' + full.client_id)
            : undefined,
        }),
      )
      return full
    },
  }
  const codeRow = (client: OAuthClientInformationFull, code: string) => {
    const row = s.one(
      'SELECT * FROM oauth_codes WHERE digest=? AND client=? AND expires>?',
      digest(code),
      client.client_id,
      Date.now(),
    )
    if (!row || !grantValid(s, row.grant_id)) throw new InvalidGrantError('Invalid or expired code')
    return row
  }
  function issue(client: string, grant: string) {
    const access = token(),
      refresh = token()
    s.run(
      'INSERT INTO oauth_tokens VALUES(?,?,?,?,?,?)',
      digest(access),
      'access',
      client,
      grant,
      resource.href,
      Date.now() + 3600000,
    )
    s.run(
      'INSERT INTO oauth_tokens VALUES(?,?,?,?,?,?)',
      digest(refresh),
      'refresh',
      client,
      grant,
      resource.href,
      Date.now() + 14400000,
    )
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refresh,
      scope,
    }
  }
  const provider: OAuthServerProvider = {
    clientsStore: clients,
    async authorize(client, params, res) {
      boundResource(params.resource)
      if (params.scopes?.some((x) => x !== scope)) throw new InvalidScopeError('Unsupported scope')
      const flow = id('link'),
        nonce = token()
      s.run(
        'INSERT INTO oauth_flow VALUES(?,?,?,?,?)',
        flow,
        digest(nonce),
        client.client_id,
        JSON.stringify(params),
        Date.now() + 300000,
      )
      res.cookie('__Host-myelin-flow', nonce, { ...cookieOptions, maxAge: 300000 })
      page(res, 'Connect Myelin to ChatGPT', pairForm(flow), true)
    },
    async challengeForAuthorizationCode(client, code) {
      return JSON.parse(codeRow(client, code).params).codeChallenge
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirect, requestedResource) {
      boundResource(requestedResource)
      return s.tx(() => {
        const row = codeRow(client, code),
          params = JSON.parse(row.params)
        if (redirect !== params.redirectUri) throw new InvalidGrantError('Redirect mismatch')
        s.run('DELETE FROM oauth_codes WHERE digest=?', digest(code))
        return issue(client.client_id, row.grant_id)
      })
    },
    async exchangeRefreshToken(client, refresh, requestedScopes, requestedResource) {
      boundResource(requestedResource)
      if (requestedScopes?.some((x) => x !== scope))
        throw new InvalidScopeError('Unsupported scope')
      return s.tx(() => {
        const row = s.one(
          "SELECT * FROM oauth_tokens WHERE digest=? AND kind='refresh' AND client=? AND expires>?",
          digest(refresh),
          client.client_id,
          Date.now(),
        )
        if (!row || !grantValid(s, row.grant_id))
          throw new InvalidGrantError('Invalid refresh token')
        s.run('DELETE FROM oauth_tokens WHERE digest=?', digest(refresh))
        return issue(client.client_id, row.grant_id)
      })
    },
    async verifyAccessToken(access) {
      const row = s.one(
        "SELECT * FROM oauth_tokens WHERE digest=? AND kind='access' AND audience=? AND expires>?",
        digest(access),
        resource.href,
        Date.now(),
      )
      if (!row || !grantValid(s, row.grant_id))
        throw new InvalidTokenError('Access expired or revoked')
      return {
        token: access,
        clientId: row.client,
        scopes: [scope],
        resource,
        expiresAt: Math.floor(row.expires / 1000),
        extra: { actor: 'operator', grantId: row.grant_id },
      }
    },
    async revokeToken(client, request) {
      const row = s.one(
        'SELECT grant_id FROM oauth_tokens WHERE digest=? AND client=?',
        digest(request.token),
        client.client_id,
      )
      if (row) s.run('UPDATE oauth_grants SET active=0 WHERE id=?', row.grant_id)
    },
  }
  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl: issuer,
      resourceServerUrl: resource,
      scopesSupported: [scope],
      resourceName: 'Myelin synthetic operator',
    }),
  )
  const form = express.urlencoded({ extended: false, limit: '4kb' })
  app.post('/link', form, (req, res) => {
    if (req.get('origin') !== origin) {
      res.sendStatus(403)
      return
    }
    try {
      const redirect = s.tx(() => {
        const flow = s.one(
          'SELECT * FROM oauth_flow WHERE id=? AND nonce=? AND expires>?',
          String(req.body.flow),
          digest(cookie(req, '__Host-myelin-flow')),
          Date.now(),
        )
        insist(
          flow &&
            typeof req.body.code === 'string' &&
            s.run(
              'DELETE FROM oauth_pairs WHERE digest=? AND expires>?',
              digest(req.body.code),
              Date.now(),
            ).changes === 1,
          'invalid_pair',
        )
        s.run('DELETE FROM oauth_flow WHERE id=?', flow.id)
        const grant = id('grant'),
          session = token(),
          code = token(),
          until = Date.now() + 14400000
        s.run('INSERT INTO oauth_grants VALUES(?,1,?)', grant, until)
        s.run('INSERT INTO oauth_sessions VALUES(?,?,?)', digest(session), grant, until)
        s.run(
          'INSERT INTO oauth_codes VALUES(?,?,?,?,?)',
          digest(code),
          flow.client,
          flow.params,
          Date.now() + 60000,
          grant,
        )
        res.cookie('__Host-myelin-session', session, { ...cookieOptions, maxAge: 14400000 })
        const params: AuthorizationParams = JSON.parse(flow.params),
          url = new URL(params.redirectUri)
        url.searchParams.set('code', code)
        if (params.state) url.searchParams.set('state', params.state)
        return url.href
      })
      res.set('Cache-Control', 'no-store').redirect(303, redirect)
    } catch {
      res.status(403)
      const same = s.one(
        'SELECT id FROM oauth_flow WHERE id=? AND nonce=? AND expires>?',
        String(req.body.flow),
        digest(cookie(req, '__Host-myelin-flow')),
        Date.now(),
      )
      if (same) page(res, 'Try another pairing code', pairForm(same.id, true), true)
      else
        page(
          res,
          'Connection request expired',
          '<p>Return to ChatGPT and choose Connect again. You will get a new authorization window.</p>',
        )
    }
  })
  const browserSession = (req: Request) => {
    const key = digest(cookie(req, '__Host-myelin-session')),
      session = s.one(
        'SELECT grant_id FROM oauth_sessions WHERE digest=? AND expires>?',
        key,
        Date.now(),
      )
    insist(session && grantValid(s, session.grant_id), 'signed_in_operator_required', 'DENIED')
    return key
  }
  app.get('/review/:id', (req, res) => {
    try {
      const session = browserSession(req),
        previewId = String(req.params.id),
        grant = s.one('SELECT grant_id FROM oauth_sessions WHERE digest=?', session)!.grant_id,
        { d, a } = withReview(s, grant, previewId, (db) => terms(db, 'operator', previewId)),
        nonce = token()
      s.run(
        'INSERT INTO review_forms VALUES(?,?,?,?,?)',
        digest(nonce),
        session,
        previewId,
        hash(d),
        Date.now() + 120000,
      )
      page(
        res,
        'Review your permission',
        reviewBody(d, nonce, Math.min(a.expires, Date.now() + 120000)),
      )
    } catch {
      res.status(403)
      page(
        res,
        'Operator session required',
        '<p>Use the browser that authorized this connection, or approve the preview from the local operator terminal.</p>',
      )
    }
  })
  app.post('/review/:id', form, (req, res) => {
    try {
      insist(req.get('origin') === origin, 'origin_mismatch')
      const session = browserSession(req),
        previewId = String(req.params.id)
      const f = s.one(
        'SELECT * FROM review_forms WHERE digest=? AND session=? AND preview=? AND expires>?',
        digest(String(req.body.nonce)),
        session,
        previewId,
        Date.now(),
      )
      insist(f, 'review_expired')
      const grant = s.one('SELECT grant_id FROM oauth_sessions WHERE digest=?', session)!.grant_id
      s.run('DELETE FROM review_forms WHERE digest=?', f.digest)
      const result = withReview(s, grant, previewId, (db) => {
        const { d } = terms(db, 'operator', previewId)
        approveLocally(db, previewId, f.terms)
        return commit(db, 'operator', previewId, d.action)
      })
      page(res, 'Change recorded', appliedBody(result))
    } catch {
      res.status(403)
      page(res, 'Change blocked', '<p>Generate a fresh preview and review its current terms.</p>')
    }
  })
  return requireBearerAuth({
    verifier: provider,
    requiredScopes: [scope],
    expectedResource: resource,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
  })
}

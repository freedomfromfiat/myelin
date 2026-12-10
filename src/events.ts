import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { Secrets } from './vault.ts'
export { diskVault, vault } from './vault.ts'
import { z } from 'zod'
import { McpServer, ProtocolError, type ServerCapabilities } from '@modelcontextprotocol/server'
import { authorized, hash, id, type Actor, type Store } from './store.ts'
import { Repo } from './tools.ts'
import { callbackError, callbackURL, publicPost, signedHeaders, type Poster } from './webhook.ts'
import { eventTables } from './outbox.ts'
import { grantValid } from './oauth.ts'
const filter = z.strictObject({ repo: Repo })
const eventName = z.literal('exception.detected')
const address = z.strictObject({ mode: z.literal('webhook'), url: z.string().max(2048) })
export const Subscribe = z
  .object({
    name: eventName,
    arguments: filter,
    delivery: address.extend({ secret: z.string().max(100) }),
    ttlMs: z.number().int().positive().nullable().optional(),
    cursor: z.null().optional(),
  })
  .strict()
export const Unsubscribe = z
  .object({ name: eventName, arguments: filter, delivery: address })
  .strict()
const fields = z.strictObject({
  repo: Repo,
  buildId: z.string(),
  executionId: z.string(),
  capabilityId: z.string(),
  version: z.number().int(),
  reason: z.string(),
})
const definition = {
  name: 'exception.detected',
  description:
    'An approved CI capability encountered an unresolved exception in your authorized repository.',
  delivery: ['webhook'],
  inputSchema: z.toJSONSchema(filter),
  payloadSchema: z.toJSONSchema(fields),
}
export function eventService(s: Store, secrets: Secrets, post: Poster = publicPost) {
  eventTables(s)
  function access(actor: Actor, grant: string, repo: string) {
    if (!grantValid(s, grant)) throw new ProtocolError(-32001, 'Authorization revoked')
    authorized(s, actor, repo)
  }
  function identity(actor: Actor, args: z.infer<typeof Unsubscribe>) {
    return (
      'sub_' +
      hash([actor, args.name, args.arguments, callbackURL(args.delivery.url).href]).slice(0, 36)
    )
  }
  async function subscribe(actor: Actor, grant: string, raw: z.infer<typeof Subscribe>) {
    const args = Subscribe.parse(raw),
      repo = args.arguments.repo
    access(actor, grant, repo)
    const secret = args.delivery.secret
    if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret))
      throw new ProtocolError(-32602, 'Invalid signing secret')
    const bytes = Buffer.from(secret.slice(6), 'base64')
    if (bytes.length < 24 || bytes.length > 64 || bytes.toString('base64') !== secret.slice(6))
      throw new ProtocolError(-32602, 'Invalid signing secret')
    const sub = identity(actor, args),
      url = callbackURL(args.delivery.url).href
    const old = s.one('SELECT * FROM subscriptions WHERE id=?', sub),
      same = old && secrets.open(old.secret, sub) === secret
    const needsVerification =
      !old?.active || old.grant_id !== grant || !same || old.verified < Date.now() - 300000
    if (needsVerification) {
      const challenge = randomBytes(32).toString('base64url'),
        body = JSON.stringify({ type: 'verification', challenge })
      let response
      try {
        response = await post(url, body, signedHeaders(sub, [secret], id('verify'), body), () =>
          access(actor, grant, repo),
        )
      } catch (e) {
        if (e instanceof ProtocolError) throw e
        const code = (e as NodeJS.ErrnoException).code
        throw callbackError(
          ['ENOTFOUND', 'EAI_AGAIN'].includes(code || '')
            ? 'dns_unavailable'
            : code === 'ABORT_ERR'
              ? 'timeout'
              : 'network_error',
        )
      }
      let echo
      try {
        echo = JSON.parse(response.body).challenge
      } catch {}
      if (
        response.status < 200 ||
        response.status >= 300 ||
        typeof echo !== 'string' ||
        Buffer.byteLength(echo) !== Buffer.byteLength(challenge) ||
        !timingSafeEqual(Buffer.from(echo), Buffer.from(challenge))
      )
        throw callbackError('challenge_failed')
    }
    access(actor, grant, repo)
    const until = Date.now() + Math.min(args.ttlMs ?? 3600000, 3600000)
    s.tx(() => {
      const prior = s.one('SELECT * FROM subscriptions WHERE id=?', sub)
      if (
        (prior?.verified ?? null) !== (old?.verified ?? null) ||
        prior?.active !== old?.active ||
        prior?.secret !== old?.secret
      )
        throw callbackError('subscription_changed')
      const priorKey = same ? old?.old_secret : old?.secret
      s.run(
        `INSERT INTO subscriptions VALUES(?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET grant_id=excluded.grant_id,secret=excluded.secret,old_secret=excluded.old_secret,rotate_until=excluded.rotate_until,verified=excluded.verified,expires=excluded.expires,active=1`,
        sub,
        actor,
        grant,
        repo,
        url,
        secrets.seal(secret, sub),
        priorKey ?? null,
        same ? old?.rotate_until || 0 : Date.now() + 120000,
        needsVerification ? Date.now() : old.verified,
        until,
      )
    })
    return { id: sub, refreshBefore: new Date(until).toISOString(), cursor: null, truncated: false }
  }
  function unsubscribe(actor: Actor, grant: string, args: z.infer<typeof Unsubscribe>) {
    if (!grantValid(s, grant)) throw new ProtocolError(-32001, 'Authorization revoked')
    const sub = identity(actor, Unsubscribe.parse(args))
    s.tx(() => {
      s.run('UPDATE subscriptions SET active=0,old_secret=NULL WHERE id=? AND actor=?', sub, actor)
      s.run(
        "UPDATE deliveries SET state='cancelled' WHERE subscription=? AND state IN ('pending','sending')",
        sub,
      )
    })
    return {}
  }
  async function drain() {
    const job = s.tx(() => {
      const j = s.one(
        "SELECT * FROM deliveries WHERE state IN ('pending','sending') AND due<=? ORDER BY due LIMIT 1",
        Date.now(),
      )
      if (!j) return
      const lease = id('lease')
      s.run(
        "UPDATE deliveries SET state='sending',lease=?,due=?,attempts=attempts+1 WHERE event=? AND subscription=?",
        lease,
        Date.now() + 15000,
        j.event,
        j.subscription,
      )
      return { ...j, lease, attempts: j.attempts + 1 } as {
        event: string
        subscription: string
        attempts: number
        lease: string
      }
    })
    if (!job) return false
    const sub = s.one('SELECT * FROM subscriptions WHERE id=?', job.subscription)!,
      event = s.one('SELECT * FROM events WHERE id=?', job.event)!
    let state = 'cancelled',
      status = 0
    const permitted = () => {
      const current = s.one('SELECT * FROM subscriptions WHERE id=?', sub.id)
      if (!current?.active || current.expires <= Date.now() || current.verified !== sub.verified)
        return false
      const cap = s.one(
        'SELECT state,scope FROM caps WHERE id=? AND version=?',
        event.cap,
        event.version,
      )
      try {
        access(sub.actor, sub.grant_id, sub.repo)
        return (
          event.repo === sub.repo &&
          cap?.state === 'ACTIVE' &&
          JSON.parse(cap.scope).includes(sub.repo)
        )
      } catch {
        return false
      }
    }
    if (permitted() && job.attempts <= 4) {
      try {
        const keys = [secrets.open(sub.secret, sub.id)]
        if (sub.old_secret && sub.rotate_until > Date.now())
          keys.push(secrets.open(sub.old_secret, sub.id))
        const result = await post(
          sub.url,
          event.body,
          signedHeaders(sub.id, keys, event.id, event.body),
          () => {
            if (!permitted()) throw callbackError('access_changed')
          },
        )
        status = result.status
        state =
          status >= 200 && status < 300
            ? 'delivered'
            : status === 408 || status === 429 || status >= 500
              ? 'pending'
              : 'terminal'
      } catch {
        state = permitted() ? 'pending' : 'cancelled'
      }
    }
    if (state === 'pending' && job.attempts >= 4) state = 'terminal'
    s.run(
      "UPDATE deliveries SET state=?,status=?,due=?,lease=NULL WHERE event=? AND subscription=? AND state='sending' AND lease=?",
      state,
      status,
      Date.now() + 1000 * 2 ** job.attempts,
      job.event,
      sub.id,
      job.lease,
    )
    return true
  }
  return { subscribe, unsubscribe, drain, definition }
}
export function registerEvents(
  server: McpServer,
  actor: Actor,
  grant: string,
  events: ReturnType<typeof eventService>,
) {
  const capabilities: ServerCapabilities & { events: Record<string, never> } = { events: {} }
  server.server.registerCapabilities(capabilities)
  server.server.setRequestHandler(
    'events/list',
    { params: z.object({ cursor: z.null().optional() }).optional() },
    async () => ({ events: [definition] }),
  )
  server.server.setRequestHandler('events/subscribe', { params: Subscribe }, (args) =>
    events.subscribe(actor, grant, args),
  )
  server.server.setRequestHandler('events/unsubscribe', { params: Unsubscribe }, async (args) =>
    events.unsubscribe(actor, grant, args),
  )
}

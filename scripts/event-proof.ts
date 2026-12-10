import { lookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Webhook } from 'standardwebhooks'
import { z } from 'zod'
import { connect } from './client.ts'
import { prepare } from './replay.ts'
import { Store, insist, now } from '../src/store.ts'
import { diskVault, eventService } from '../src/events.ts'
const secret = 'whsec_' + randomBytes(32).toString('base64'),
  receiverId = randomBytes(16).toString('hex')
const received: Record<string, any>[] = []
const investigateReceived = process.argv.includes('--investigate')
let registeredId: string | undefined
type Handling = { eventId: string; executionId: string; report: Record<string, any> }
let handling: Promise<Handling | Error> | undefined
async function reviewAcceptedEvent(
  eventId: string,
  executionId: string,
  buildId: string,
): Promise<Handling> {
  const receipt = await c.call('get_execution_receipt', { executionId })
  insist(
    receipt.result.status === 'ESCALATED' &&
      receipt.repo === 'atlas' &&
      receipt.buildId === buildId,
    'receiver_scope_mismatch',
  )
  const report = await c.call('investigate_exception', { executionId })
  insist(
    report.executionId === executionId && report.evidence.buildId === buildId,
    'review_correlation_mismatch',
  )
  return { eventId, executionId, report }
}
const receiver = createServer(async (req, res) => {
  if (req.url !== '/proof/' + receiverId || req.method !== 'POST') {
    res.writeHead(404).end()
    return
  }
  let body = ''
  for await (const part of req) {
    body += part
    if (body.length > 6000) {
      res.writeHead(413).end()
      return
    }
  }
  try {
    const data = new Webhook(secret).verify(body, req.headers as Record<string, string>) as Record<
      string,
      any
    >
    const isVerification = data.type === 'verification'
    const status = !isVerification && received.filter((x) => x.eventId).length === 0 ? 503 : 200
    if (!isVerification) {
      insist(
        data.name === 'exception.detected' &&
          data.data?.repo === 'atlas' &&
          req.headers['x-mcp-subscription-id'] === registeredId &&
          req.headers['webhook-id'] === data.eventId,
        'receiver_filter_mismatch',
      )
    }
    if (investigateReceived && status === 200 && !isVerification && !handling) {
      handling = reviewAcceptedEvent(data.eventId, data.data.executionId, data.data.buildId).catch(
        (e) => (e instanceof Error ? e : new Error('investigation_failed')),
      )
    }
    received.push({
      verified: true,
      kind: isVerification ? 'verification' : 'delivery',
      eventId: data.eventId,
      signingTimestamp: req.headers['webhook-timestamp'],
      subscriptionId: req.headers['x-mcp-subscription-id'],
      status,
      at: now(),
      data: data.data,
    })
    res
      .writeHead(status, { 'Content-Type': 'application/json' })
      .end(
        JSON.stringify(
          isVerification ? { challenge: data.challenge } : { accepted: status === 200 },
        ),
      )
  } catch {
    res.writeHead(403).end()
  }
})
await new Promise<void>((resolve, reject) => {
  receiver.listen(0, '127.0.0.1', resolve)
  receiver.once('error', reject)
})
const addr = receiver.address()
insist(addr && typeof addr !== 'string', 'receiver_unavailable')
const bin = process.env.MYELIN_CLOUDFLARED || 'cloudflared'
const tunnel = spawn(
  bin,
  ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', 'http://127.0.0.1:' + addr.port],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)
const db = join(mkdtempSync(join(tmpdir(), 'myelin-events-')), 'proof.sqlite')
const s = new Store(db),
  k = await prepare(s, 'triage')
const c = await connect({ db })
const events = eventService(s, diskVault())
try {
  const origin = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error('HTTPS receiver tunnel registration timed out')),
      30000,
    )
    tunnel.on('error', (e) => {
      clearTimeout(t)
      reject(e)
    })
    tunnel.stderr.on('data', (chunk: Buffer) => {
      const url = chunk.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
      if (url) {
        clearTimeout(t)
        resolve(url[0])
      }
    })
  })
  console.log('Independent HTTPS receiver registered:', origin)
  for (let attempt = 0; attempt < 45; attempt++) {
    try {
      await lookup(new URL(origin).hostname)
      break
    } catch {
      if (attempt === 44) throw new Error('Receiver DNS never propagated')
      await delay(3000)
    }
  }
  const discovery = await c.client.request(
    { method: 'events/list', params: {} },
    z.object({ events: z.array(z.record(z.string(), z.unknown())) }),
  )
  const url = origin + '/proof/' + receiverId,
    params = {
      name: 'exception.detected',
      arguments: { repo: 'atlas' },
      delivery: { mode: 'webhook', url, secret },
    }
  let subscription: null | { id: string; refreshBefore: string } = null
  for (let i = 0; i < 12 && !subscription; i++) {
    try {
      subscription = await c.client.request(
        { method: 'events/subscribe', params },
        z.object({ id: z.string(), refreshBefore: z.string() }),
      )
    } catch (e) {
      console.log('Verification attempt', i + 1, (e as { data?: { reason?: string } }).data?.reason)
      if (i === 11) throw e
      await delay(3000)
    }
  }
  registeredId = subscription!.id
  const r = await c.call('run_capability', { ...k, buildId: 'B-103', eventId: 'event-proof' })
  for (let i = 0; i < 20 && received.filter((x) => x.eventId).length < 2; i++) {
    await events.drain()
    await delay(400)
  }
  const final = s.one('SELECT state,attempts,status FROM deliveries')
  insist(final?.state === 'delivered' && final.attempts === 2, 'delivery_incomplete')
  await c.client.request(
    { method: 'events/unsubscribe', params: { ...params, delivery: { mode: 'webhook', url } } },
    z.object({}),
  )
  insist(
    s.one('SELECT active FROM subscriptions WHERE id=?', subscription!.id)?.active === 0,
    'unsubscribe_failed',
  )
  const handled = await handling
  if (handled instanceof Error) throw handled
  if (investigateReceived) {
    insist(
      handled?.executionId === r.executionId &&
        s.one('SELECT state FROM investigations WHERE execution=?', r.executionId)?.state ===
          'REVIEWED',
      'handling_not_persisted',
    )
  }
  const evidence = {
    handling: handled
      ? { surface: 'Independent HTTPS receiver invoking the bounded Astra review tool', ...handled }
      : undefined,
    surface: 'Private stdio MCP client and independent public HTTPS Standard Webhooks receiver',
    at: now(),
    discovery,
    subscription,
    receipt: { executionId: r.executionId, result: r.result, reason: r.reason },
    receiver: received,
    final,
    unsubscribed: true,
    dotInvestigation: 'unverified',
  }
  writeFileSync(
    investigateReceived ? 'evidence/event-investigation.json' : 'evidence/event-delivery.json',
    JSON.stringify(evidence, null, 2) + '\n',
  )
  console.log(
    JSON.stringify({
      subscription: subscription!.id,
      deliveries: received.length,
      final,
      unsubscribed: true,
      reviewResponse: handled?.report.responseId,
    }),
  )
} finally {
  await c.close()
  tunnel.kill('SIGTERM')
  receiver.closeAllConnections()
  receiver.close()
  s.db.close()
}

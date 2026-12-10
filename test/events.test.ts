import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { Webhook } from 'standardwebhooks'
import { Store } from '../src/store.ts'
import { prepare } from '../scripts/replay.ts'
import { run } from '../src/capabilities.ts'
import { eventService, vault } from '../src/events.ts'
import { publicAddress, callbackURL, signedHeaders, type Poster } from '../src/webhook.ts'
import { authTables } from '../src/oauth.ts'
const key = { capabilityId: 'cap_triage', version: 1 }
const secret = 'whsec_' + randomBytes(32).toString('base64')
const args = {
  name: 'exception.detected' as const,
  arguments: { repo: 'atlas' as const },
  delivery: { mode: 'webhook' as const, url: 'https://receiver.example.com/events', secret },
}
const unsub = { ...args, delivery: { mode: 'webhook' as const, url: args.delivery.url } }
async function setup(statuses: number[] = [200]) {
  const s = new Store(':memory:')
  await prepare(s, 'triage')
  authTables(s)
  const received: { message: any; headers: Record<string, string> }[] = []
  let accept = secret
  const post: Poster = async (_url, body, headers) => {
    const message = new Webhook(accept).verify(body, headers) as any
    received.push({ message, headers })
    if (message.type === 'verification')
      return { status: 200, body: JSON.stringify({ challenge: message.challenge }) }
    return { status: statuses.shift() ?? 200, body: '' }
  }
  const v = vault(randomBytes(32)),
    e = eventService(s, v, post)
  return {
    s,
    e,
    v,
    post,
    received,
    acceptKey: (key: string) => {
      accept = key
    },
  }
}
test('subscribing verifies challenge and signature; repeat and rotation preserve identity', async () => {
  const { s, e, received, acceptKey } = await setup()
  const first = await e.subscribe('operator', 'local', args)
  const again = await e.subscribe('operator', 'local', args)
  assert.equal(first.id, again.id)
  assert.equal(received.length, 1)
  assert.equal(s.one('SELECT * FROM subscriptions')?.secret.includes('whsec_'), false)
  const second = 'whsec_' + randomBytes(32).toString('base64')
  acceptKey(second)
  const rotated = await e.subscribe('operator', 'local', {
    ...args,
    delivery: { ...args.delivery, secret: second },
  })
  assert.equal(rotated.id, first.id)
  assert.equal(received.length, 2)
  await run(s, 'operator', key, 'B-103', 'signal')
  await e.drain()
  const final = received.at(-1)!
  assert.equal(final.message.name, 'exception.detected')
  new Webhook(secret).verify(JSON.stringify(final.message), final.headers)
  assert.throws(() =>
    new Webhook(secret).verify(
      JSON.stringify({ ...final.message, name: 'changed' }),
      final.headers,
    ),
  )
})
test('only matching repository receives an event, duplicate exceptions do not wake it again', async () => {
  const { s, e, received } = await setup()
  await e.subscribe('operator', 'local', { ...args, arguments: { repo: 'beacon' } })
  await run(s, 'operator', key, 'B-103', 'beacon-filter')
  assert.equal(await e.drain(), false)
  await e.subscribe('operator', 'local', args)
  await run(s, 'operator', key, 'B-304', 'match')
  await run(s, 'operator', key, 'B-304', 'second-event-for-same-failure')
  await e.drain()
  assert.equal(await e.drain(), false)
  assert.equal(received.filter((r) => r.message.eventId).length, 1)
  assert.equal(received.at(-1)!.message.data.repo, 'atlas')
  assert.equal(received.at(-1)!.message.data.buildId, 'B-304')
})
test('retries retain event identity and sign the exact payload at a fresh timestamp', async () => {
  const { s, e, received } = await setup([503, 200])
  await e.subscribe('operator', 'local', args)
  await run(s, 'operator', key, 'B-103', 'retry')
  await e.drain()
  assert.equal(s.one('SELECT state FROM deliveries')?.state, 'pending')
  await new Promise((r) => setTimeout(r, 1050))
  s.run('UPDATE deliveries SET due=0')
  await e.drain()
  const [a, b] = received.filter((r) => r.message.eventId)
  assert.equal(a.message.eventId, b.message.eventId)
  assert.equal(a.headers['webhook-id'], b.headers['webhook-id'])
  assert.notEqual(a.headers['webhook-signature'], b.headers['webhook-signature'])
  assert.equal(s.one('SELECT state FROM deliveries')?.state, 'delivered')
})
for (const terminal of [410, 413, 302])
  test('HTTP ' + terminal + ' stops delivery retries', async () => {
    const { s, e } = await setup([terminal])
    await e.subscribe('operator', 'local', args)
    await run(s, 'operator', key, 'B-103', 'terminal')
    await e.drain()
    assert.equal(s.one('SELECT state FROM deliveries')?.state, 'terminal')
    assert.equal(await e.drain(), false)
  })
for (const action of ['revoke', 'expire', 'unsubscribe', 'disconnect'] as const)
  test(action + ' suppresses queued delivery', async () => {
    const { s, e, received } = await setup()
    s.run('INSERT INTO oauth_grants VALUES(?,1,?)', 'grant1', Date.now() + 60000)
    await e.subscribe('operator', 'grant1', args)
    await run(s, 'operator', key, 'B-103', 'policy')
    if (action === 'revoke')
      s.run("UPDATE grants SET enabled=0 WHERE actor='operator' AND repo='atlas'")
    if (action === 'expire') s.run('UPDATE subscriptions SET expires=0')
    if (action === 'unsubscribe') {
      e.unsubscribe('operator', 'grant1', unsub)
      e.unsubscribe('operator', 'grant1', unsub)
    }
    if (action === 'disconnect') s.run('UPDATE oauth_grants SET active=0')
    await e.drain()
    assert.equal(received.filter((r) => r.message.eventId).length, 0)
    assert.equal(s.one('SELECT state FROM deliveries')?.state, 'cancelled')
  })
test('invalid callbacks, secrets, failed verification and missing access create no subscription', async () => {
  const { s, e, v } = await setup()
  for (const u of [
    'http://receiver.example.com',
    'https://127.0.0.1',
    'https://[::1]',
    'https://user@receiver.example.com',
    'https://receiver.example.com:8443',
    'https://x.local',
    'https://receiver.example.com/#fragment',
  ])
    assert.throws(() => callbackURL(u))
  for (const a of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '::ffff:127.0.0.1',
    'fd00::1',
    '::1',
    '2001:db8::1',
  ])
    assert.equal(publicAddress(a), false, a)
  for (const a of ['1.1.1.1', '2606:4700:4700::1111']) assert.equal(publicAddress(a), true, a)
  await assert.rejects(() =>
    e.subscribe('reader', 'local', { ...args, arguments: { repo: 'beacon' } }),
  )
  await assert.rejects(() =>
    e.subscribe('operator', 'local', {
      ...args,
      delivery: { ...args.delivery, secret: 'whsec_x' },
    }),
  )
  const bad = eventService(s, v, async () => ({ status: 200, body: '{"challenge":"incorrect"}' }))
  await assert.rejects(() => bad.subscribe('operator', 'local', args), /CallbackEndpointError/)
  assert.equal(s.one('SELECT count(*) AS n FROM subscriptions')?.n, 0)
})
test('revoked access at subscription verification time aborts registration', async () => {
  const { s, v } = await setup()
  const e = eventService(s, v, async (_url, body) => {
    s.run("UPDATE grants SET enabled=0 WHERE actor='operator' AND repo='atlas'")
    return { status: 200, body }
  })
  await assert.rejects(() => e.subscribe('operator', 'local', args))
  assert.equal(s.one('SELECT count(*) AS n FROM subscriptions')?.n, 0)
})
test('exhausted four-attempt budget is terminal; anonymous executions cannot enqueue privileged events', async () => {
  const { s, e } = await setup([503, 503, 503, 503, 200])
  await e.subscribe('operator', 'local', args)
  await run(s, 'demo', key, 'B-103', 'anon')
  assert.equal(await e.drain(), false)
  await run(s, 'operator', key, 'B-103', 'authorized')
  for (let i = 0; i < 6; i++) {
    s.run('UPDATE deliveries SET due=0')
    await e.drain()
  }
  const d = s.one('SELECT state,attempts FROM deliveries')
  assert.equal(d?.attempts, 4)
  assert.equal(d?.state, 'terminal')
})
test('webhook verification rejects mismatched bytes and a stale signature', () => {
  const old = signedHeaders('sub', [secret], 'evt', '{}', new Date(Date.now() - 600000))
  assert.throws(() => new Webhook(secret).verify('{}', old))
  assert.throws(() =>
    new Webhook(secret).verify('{"a":1}', signedHeaders('sub', [secret], 'evt', '{}')),
  )
})

test('a pending signed delivery resumes from the SQLite outbox after closing and reopening the database', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'myelin-event-restart-')), 'state.sqlite')
  const v = vault(randomBytes(32)),
    deliveries: string[] = []
  const post: Poster = async (_url, body, headers) => {
    const data = new Webhook(secret).verify(body, headers) as {
      type?: string
      challenge?: string
      eventId?: string
    }
    if (data.eventId) deliveries.push(data.eventId)
    return { status: 200, body: JSON.stringify({ challenge: data.challenge }) }
  }
  let s = new Store(path)
  try {
    await prepare(s, 'triage')
    authTables(s)
    const e = eventService(s, v, post)
    await e.subscribe('operator', 'local', args)
    await run(s, 'operator', key, 'B-103', 'before-restart')
    assert.equal(s.one('SELECT state FROM deliveries')?.state, 'pending')
    s.db.close()
    s = new Store(path)
    await eventService(s, v, post).drain()
    assert.equal(deliveries.length, 1)
    assert.equal(s.one('SELECT state FROM deliveries')?.state, 'delivered')
  } finally {
    s.db.close()
  }
})

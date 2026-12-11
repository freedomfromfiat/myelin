import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store } from '../src/store.ts'
import { panelData } from '../src/panel.ts'
import { recording } from '../src/activity.ts'
import { begin, observe, complete } from '../src/tools.ts'
import { importCandidate, prepare } from '../scripts/replay.ts'
import { validate, run, reusable, capability } from '../src/capabilities.ts'
import { preview, approveLocally, commit } from '../src/approval.ts'
import { readiness, outcome } from '../src/experience.ts'
import { httpApp } from '../src/http.ts'

test('an open investigation follows only its own actual reads and persisted job outcome', async () => {
  const s = new Store(':memory:')
  try {
    const t = begin(s, 'operator', 'triage', 'B-101'),
      another = begin(s, 'operator', 'classify', 'B-105')
    observe(s, 'operator', t.traceId, 'read_build', { buildId: 'B-101' })
    observe(s, 'operator', another.traceId, 'read_build', { buildId: 'B-105' })
    const view = () => panelData(s, 'operator', undefined, undefined, t.traceId)
    assert.equal(view().selected, null)
    assert.equal(view().source?.observations[0].result.buildId, 'B-101')
    assert.equal(view().source?.observations.length, 1)
    assert.ok(!Object.hasOwn(view().source!.observations[0].result, 'log'))
    assert.throws(() => panelData(s, 'demo', undefined, undefined, t.traceId), /trace_unavailable/)
    complete(s, 'operator', t.traceId)
    await assert.rejects(
      recording(s, t.traceId, 'compile', async () => {
        assert.equal(view().source!.jobs[0].finished, null)
        throw new Error('test failure')
      }),
    )
    assert.equal(view().source!.jobs[0].outcome, 'failed')
    s.run("UPDATE grants SET enabled=0 WHERE actor='operator' AND repo='atlas'")
    assert.throws(view, /repository_out_of_scope/)
  } finally {
    s.db.close()
  }
})
test('the exact repository chosen for first approval applies and cannot expand on retry', async () => {
  const s = new Store(':memory:')
  try {
    const k = importCandidate(s, 'triage', 2)
    await validate(s, 'operator', k)
    const p = preview(s, 'operator', { ...k, action: 'activate', repositories: ['beacon'] })
    assert.equal(readiness(capability(s, k)), 'Awaiting approval')
    assert.throws(
      () => commit(s, 'operator', p.previewId, 'activate'),
      /explicit_approval_required/,
    )
    approveLocally(s, p.previewId, p.digest)
    commit(s, 'operator', p.previewId, 'activate')
    assert.deepEqual(capability(s, k).scope, ['beacon'])
    const r = await run(s, 'operator', k, 'B-104')
    assert.equal(outcome(r).label, 'Access denied')
    assert.deepEqual(r.steps, [])
    assert.equal(panelData(s, 'operator', k).approval?.action, 'activate')
    assert.throws(
      () => preview(s, 'operator', { ...k, action: 'disable', repositories: ['atlas'] }),
      /unexpected_scope/,
    )
  } finally {
    s.db.close()
  }
})
test('conversational reuse pins the newest promoted version and respects removal of permission', async () => {
  const s = new Store(':memory:')
  try {
    await prepare(s, 'triage')
    const k = await prepare(s, 'triage', 2),
      p = preview(s, 'operator', { ...k, action: 'disable' })
    assert.deepEqual(reusable(s), k)
    approveLocally(s, p.previewId, p.digest)
    commit(s, 'operator', p.previewId, 'disable')
    assert.throws(() => reusable(s), /no_approved_procedure/)
  } finally {
    s.db.close()
  }
})
test('reuse records contain fresh bounded evidence and distinguish successful work from exceptions and denials', async () => {
  const s = new Store(':memory:')
  try {
    const k = await prepare(s, 'triage', 2)
    const a = await run(s, 'operator', k, 'B-104', 'record-1')
    assert.equal(a.steps[0].outputs?.buildId, 'B-104')
    assert.ok(!Object.hasOwn(a.steps[0].outputs!, 'log'))
    assert.equal(a.result.action, 'RECOMMEND_OPEN')
    s.run("UPDATE builds SET fingerprint='TS2322',version=2 WHERE id='B-104'")
    const b = await run(s, 'operator', k, 'B-104', 'record-2')
    assert.equal(b.result.incidentId, 'I-71')
    assert.equal(b.buildVersion, 2)
    const ex = await run(s, 'operator', k, 'B-103')
    assert.equal(outcome(ex).label, 'Needs investigation')
    await run(s, 'operator', k, 'B-106')
    const p = panelData(s, 'operator', k)
    assert.deepEqual(
      { ...p.totals },
      { runs: 4, completed: 2, escalated: 1, denied: 1, workerCalls: 0 },
    )
    assert.equal(p.generation?.calls, 1)
    assert.equal(panelData(s, 'demo', k).source, null)
    assert.deepEqual(panelData(s, 'demo', k).receipts, [])
    assert.equal(panelData(s, 'demo', k).totals, null)
    assert.equal(panelData(s, 'demo', k).generation, null)
  } finally {
    s.db.close()
  }
})
test('the public example has a closed input set and enforces demo access and event identity', async () => {
  const s = new Store(':memory:')
  await prepare(s, 'triage')
  const { app } = httpApp(s)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((r) => server.once('listening', r))
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const origin = 'http://127.0.0.1:' + addr.port,
    url = origin + '/try',
    eventId = randomUUID()
  const post = (buildId: string, id: string = eventId, from = origin) =>
    fetch(url, {
      method: 'POST',
      headers: { origin: from },
      body: new URLSearchParams({ buildId, eventId: id, version: '1' }),
    })
  try {
    assert.equal((await fetch(url)).status, 200)
    assert.equal((await post('B-104', eventId, 'https://outside.example')).status, 403)
    assert.equal((await post('B-206')).status, 400)
    assert.match(await (await post('B-104')).text(), /Completed/)
    await post('B-104')
    assert.equal(s.one('SELECT count(*) n FROM executions')?.n, 1)
    assert.match(await (await post('B-103', randomUUID())).text(), /Needs investigation/)
    const denied = await (await post('B-106', randomUUID())).text()
    assert.match(denied, /Access denied/)
    assert.ok(!denied.includes('CACHE-502'))
    assert.equal(s.one('SELECT count(*) n FROM operations')?.n, 0)
    assert.equal(s.one('SELECT count(*) n FROM approvals WHERE consumed=0')?.n, 0)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    s.db.close()
  }
})

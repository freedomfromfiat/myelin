import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, Stop, hash } from '../src/store.ts'
import { authTables } from '../src/oauth.ts'
import { startTrial, openTrial, withTrace, withReview } from '../src/trials.ts'
import { guided } from '../src/guided.ts'
import { prepare } from '../scripts/replay.ts'
import { observe, complete } from '../src/tools.ts'
import { approveLocally, commit, terms } from '../src/approval.ts'
import { recording } from '../src/activity.ts'
import { validate } from '../src/capabilities.ts'
import { importCandidate } from '../scripts/replay.ts'

test('a guided start is idempotent by request and isolated by grant, trace and database', async () => {
  const root = new Store(':memory:')
  try {
    authTables(root)
    for (const key of ['first', 'second'])
      root.run('INSERT INTO oauth_grants VALUES(?,1,?)', key, Date.now() + 60000)
    const a = startTrial(root, 'operator', 'first', 'same'),
      b = startTrial(root, 'operator', 'second', 'same')
    assert.equal(startTrial(root, 'operator', 'first', 'same').id, a.id)
    assert.notEqual(a.id, b.id)
    assert.throws(() => openTrial(root, 'operator', 'second', a.id), /experiment_unavailable/)
    assert.throws(() => openTrial(root, 'demo', 'first', a.id), /local_operator_required/)
    withTrace(root, 'operator', 'first', a.trace, (db) =>
      observe(db, 'operator', a.trace, 'read_build', { buildId: 'B-101' }),
    )
    const v = await guided(root, 'operator', 'first', undefined, {
      action: 'status',
      experimentId: a.id,
    })
    assert.equal(v.source?.observations.length, 1)
    assert.equal(
      (
        await guided(root, 'operator', 'second', undefined, {
          action: 'status',
          experimentId: b.id,
        })
      ).source?.observations.length,
      0,
    )
    assert.equal(root.one('SELECT count(*) n FROM observations')?.n, 0)
    await assert.rejects(
      guided(root, 'operator', 'first', undefined, { action: 'teach', experimentId: a.id }),
      /finish_first_round/,
    )
    await guided(root, 'operator', 'first', undefined, { action: 'cancel', experimentId: a.id })
    assert.throws(
      () =>
        withTrace(root, 'operator', 'first', a.trace, (db) => complete(db, 'operator', a.trace)),
      /experiment_cancelled/,
    )
    root.run("UPDATE oauth_grants SET active=0 WHERE id='first'")
    await assert.rejects(
      guided(root, 'operator', 'first', undefined, { action: 'status', experimentId: a.id }),
      /experiment_unavailable/,
    )
  } finally {
    root.db.close()
  }
})
test('experiment scope challenge and restoration require separate bound approvals and preserve the shared workspace', async () => {
  const root = new Store(':memory:')
  try {
    const global = await prepare(root, 'triage'),
      baseline = root.one('SELECT state,revision,scope,digest FROM caps')
    authTables(root)
    root.run('INSERT INTO oauth_grants VALUES(?,1,?)', 'bound', Date.now() + 60000)
    root.run('INSERT INTO oauth_grants VALUES(?,1,?)', 'other', Date.now() + 60000)
    const g = startTrial(root, 'operator', 'bound')
    const t = openTrial(root, 'operator', 'bound', g.id)
    // Reuse the actual recorded compiler artifact only to exercise approval isolation here.
    await prepare(t.db, 'triage')
    const seed = t.db.one(
      "SELECT json_extract(artifact,'$.provenance.traceId') AS trace FROM caps",
    )!
    root.run('UPDATE experiments SET trace=? WHERE id=?', seed.trace, g.id)
    t.close()
    const invoke = (action: 'restrict' | 'restore' | 'again' | 'status') =>
      guided(root, 'operator', 'bound', undefined, { action, experimentId: g.id })
    const approve = (p: string) =>
      withReview(root, 'bound', p, (db) => {
        const { d } = terms(db, 'operator', p)
        const digest = db.one('SELECT details FROM approvals WHERE id=?', p)
        assert.ok(digest)
        return d
      })
    const change = await invoke('restrict'),
      p = change.experiment.pending!.id
    assert.throws(
      () => withReview(root, 'other', p, (db) => terms(db, 'operator', p)),
      /experiment_unavailable/,
    )
    assert.equal(approve(p).action, 'scope')
    withReview(root, 'bound', p, (db) =>
      assert.throws(() => commit(db, 'operator', p, 'scope'), /explicit_approval_required/),
    )
    const apply = (key: string) =>
      withReview(root, 'bound', key, (db) => {
        const { d } = terms(db, 'operator', key)
        approveLocally(db, key, hash(d))
        commit(db, 'operator', key, 'scope')
      })
    apply(p)
    const blocked = await invoke('again')
    assert.equal(blocked.receipts[0].result.status, 'DENIED')
    const restore = await invoke('restore')
    assert.notEqual(restore.experiment.pending!.id, p)
    assert.equal((await invoke('again')).receipts[0].result.status, 'DENIED')
    apply(restore.experiment.pending!.id)
    assert.equal((await invoke('again')).receipts[0].result.status, 'SUCCEEDED')
    assert.deepEqual(root.one('SELECT state,revision,scope,digest FROM caps'), baseline)
    assert.equal(root.one('SELECT count(*) n FROM executions')?.n, 0)
    assert.equal(global.version, 1)
  } finally {
    root.db.close()
  }
})
test('a concurrent learning request is refused while an observed operation is outstanding', async () => {
  const root = new Store(':memory:')
  try {
    const g = startTrial(root, 'operator', 'local'),
      t = openTrial(root, 'operator', 'local', g.id)
    try {
      let done!: () => void
      const first = recording(
        t.db,
        g.trace,
        'compile',
        () =>
          new Promise<void>((r) => {
            done = r
          }),
      )
      await assert.rejects(
        recording(t.db, g.trace, 'compile', async () => {}),
        /learning_request_in_progress/,
      )
      done()
      await first
      assert.equal(t.db.one('SELECT count(*) n FROM learning_jobs')?.n, 1)
    } finally {
      t.close()
    }
  } finally {
    root.db.close()
  }
})
test('revocation during independent testing prevents promotion', async () => {
  const s = new Store(':memory:')
  try {
    const k = importCandidate(s, 'triage')
    let checks = 0
    await assert.rejects(
      validate(s, 'operator', k, () => {
        if (++checks === 2) throw new Stop('DENIED', 'authorization_revoked')
      }),
      /authorization_revoked/,
    )
    assert.equal(s.one('SELECT state FROM caps')?.state, 'DRAFT')
  } finally {
    s.db.close()
  }
})

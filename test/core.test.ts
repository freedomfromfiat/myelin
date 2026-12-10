import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compile } from '../src/compiler.ts'
import { panelData } from '../src/panel.ts'
import { checkGraph } from '../src/ir.ts'
import { Store, hash } from '../src/store.ts'
import { prepare, importCandidate } from '../scripts/replay.ts'
import { capability, validate, run, receipt } from '../src/capabilities.ts'
import { approveLocally, commit, preview } from '../src/approval.ts'
import { evaluate } from '../src/runtime.ts'
import { begin, observe, complete, trace, read } from '../src/tools.ts'
const key = { capabilityId: 'cap_triage', version: 1 }
const source = JSON.parse(readFileSync('evidence/cap_triage-v1.json', 'utf8'))
const shape = source.artifact.workflow
const operations = Object.keys(source.artifact.toolContracts)
async function prepared() {
  const s = new Store(':memory:')
  await prepare(s, 'triage')
  return s
}
function approved(s: Store, args: Parameters<typeof preview>[2]) {
  const p = preview(s, 'operator', args)
  approveLocally(s, p.previewId, p.digest)
  return p
}
test('two captured investigations produced distinct graph operations and returned API usage records', () => {
  const other = JSON.parse(readFileSync('evidence/cap_classify-v1.json', 'utf8'))
  for (const f of [source, other]) {
    assert.equal(hash(f.source), f.artifact.provenance.traceHash)
    assert.equal(f.compilationUsage[0].response, f.artifact.provenance.responseId)
    assert.ok(f.compilationUsage[0].usage.output_tokens > 0)
    assert.deepEqual(
      f.artifact.provenance.observationIds,
      f.source.observations.map((x: any) => x.seq),
    )
    assert.doesNotMatch(JSON.stringify(f.artifact.workflow), /B-10[12]/)
  }
  assert.ok(shape.nodes.some((n: any) => n.op === 'find_existing_incident'))
  assert.ok(other.artifact.workflow.nodes.every((n: any) => n.op !== 'find_existing_incident'))
})
for (const [name, mutate] of Object.entries({
  'unknown operation': (g: any) => {
    g.nodes[0].op = 'unregistered_action'
  },
  'invalid reference': (g: any) => {
    g.nodes[0].buildId = 'B-101'
  },
  'missing input': (g: any) => {
    delete g.input.buildId
  },
  'incompatible type': (g: any) => {
    g.nodes.find((n: any) => n.op === 'lookup_error_signature').repo = 'input.buildId'
  },
  'forward reference': (g: any) => {
    g.nodes[0].buildId = 'later.buildId'
  },
  cycle: (g: any) => {
    g.nodes[0].next = g.entry
  },
  'unbounded limit': (g: any) => {
    g.maxSteps = 999999
  },
  'unobserved tool': (g: any) => {
    checkGraph(g, ['read_build'])
  },
  'unreachable node': (g: any) => {
    g.nodes.push({ id: 'unused', op: 'escalate', reason: 'missing_evidence' })
  },
  'missing branch dependency': (g: any) => {
    const b = g.nodes.find((n: any) => n.op === 'branch')
    b.no = g.nodes.find((n: any) => n.action === 'LINK_INCIDENT').id
  },
  'forbidden transformation': (g: any) => {
    g.nodes[0].buildId = 'normalize(input.buildId)'
  },
  'unknown dispatch field': (g: any) => {
    g.nodes[0].shell = 'irrelevant'
  },
})) {
  test('compiler rejects ' + name, () => {
    const g = structuredClone(shape)
    assert.throws(() => {
      mutate(g)
      checkGraph(g, operations)
    })
  })
}
test('independent validation blocks a structurally valid candidate that reverses its known-signature predicate', async () => {
  const s = new Store(':memory:')
  importCandidate(s, 'triage')
  const a = capability(s, key).artifact
  const mutated = structuredClone(a)
  const b = mutated.workflow.nodes.find((n) => n.op === 'branch')!
  assert.equal(b.op, 'branch')
  ;[b.yes, b.no] = [b.no, b.yes]
  const { contentHash: _, ...body } = mutated
  mutated.contentHash = hash(body)
  s.run(
    'UPDATE caps SET artifact=?,digest=? WHERE id=?',
    JSON.stringify(mutated),
    mutated.contentHash,
    key.capabilityId,
  )
  const v = await validate(s, 'operator', key)
  assert.equal(v.passed, false)
  assert.ok(v.cases.some((x) => !x.passed))
  assert.equal(capability(s, key).state, 'DRAFT')
  assert.throws(() => preview(s, 'operator', { ...key, action: 'activate' }), /validation_required/)
})
test('every mandatory validation row passes for the two actual generated artifacts', async () => {
  const s = new Store(':memory:')
  for (const objective of ['triage', 'classify'] as const) {
    const k = await prepare(s, objective)
    const v = capability(s, k).validation!
    assert.equal(v.cases.length, 11)
    assert.equal(v.passed, true)
  }
})
test('new inputs use current authoritative state and unknown signatures return bounded exceptions', async () => {
  const s = await prepared()
  const before = await run(s, 'reader', key, 'B-104')
  assert.equal(before.result.action, 'RECOMMEND_OPEN')
  s.run('INSERT INTO incidents VALUES(?,?,?)', 'I-new', 'atlas', 'LOCK-DRIFT')
  const after = await run(s, 'reader', key, 'B-104')
  assert.equal(after.result.incidentId, 'I-new')
  const unknown = await run(s, 'reader', key, 'B-103')
  assert.equal(unknown.result.status, 'ESCALATED')
  assert.equal(unknown.exception?.executionId, unknown.executionId)
  assert.equal(after.workerModelCalls, 0)
})
test('postconditions detect altered incident state between the last lookup and return', async () => {
  const s = await prepared(),
    g = capability(s, key).artifact.workflow
  const e = await evaluate(s, 'operator', g, 'triage', 'B-104', ['atlas'], {
    afterStep(step) {
      if (step.op === 'find_existing_incident')
        s.run('INSERT INTO incidents VALUES(?,?,?)', 'I-added', 'atlas', 'LOCK-DRIFT')
    },
  })
  assert.equal(e.result.status, 'ESCALATED')
  assert.equal(e.reason, 'incident_postcondition')
})
test('resource version changes, cancellation and deadlines stop subsequent work', async () => {
  const s = await prepared(),
    g = capability(s, key).artifact.workflow
  const stale = await evaluate(s, 'operator', g, 'triage', 'B-105', ['atlas'], {
    afterStep(step) {
      if (step.op === 'read_build') s.run('UPDATE builds SET version=version+1 WHERE id=?', 'B-105')
    },
  })
  assert.equal(stale.reason, 'stale_resource_version')
  const ac = new AbortController()
  const cancelled = await evaluate(s, 'operator', g, 'triage', 'B-105', ['atlas'], {
    signal: ac.signal,
    afterStep() {
      ac.abort()
    },
  })
  assert.equal(cancelled.result.status, 'CANCELLED')
  assert.equal(cancelled.toolCalls, 1)
  const expired = await evaluate(s, 'operator', g, 'triage', 'B-105', ['atlas'], { deadlineMs: 0 })
  assert.equal(expired.reason, 'deadline_exceeded')
  assert.equal(expired.toolCalls, 0)
})
test('live grants and narrowed scope block execution including event replay', async () => {
  const s = await prepared(),
    r = await run(s, 'reader', key, 'B-104', 'e1')
  assert.equal(r.result.status, 'SUCCEEDED')
  assert.equal((await run(s, 'reader', key, 'B-106')).result.status, 'DENIED')
  const change = approved(s, { ...key, action: 'scope', repositories: ['beacon'] })
  commit(s, 'operator', change.previewId, 'scope')
  assert.equal((await run(s, 'reader', key, 'B-104')).result.status, 'DENIED')
  await assert.rejects(() => run(s, 'reader', key, 'B-104', 'e1'), /repository_out_of_scope/)
  assert.throws(() => receipt(s, 'reader', r.executionId), /repository_out_of_scope/)
  s.run('UPDATE grants SET enabled=0 WHERE actor=? AND repo=?', 'operator', 'beacon')
  assert.equal((await run(s, 'operator', key, 'B-106')).result.status, 'DENIED')
})
test('an in-flight workflow observes access revocation before its next read', async () => {
  const s = await prepared(),
    g = capability(s, key).artifact.workflow
  const e = await evaluate(s, 'reader', g, 'triage', 'B-105', ['atlas'], {
    afterStep() {
      s.run("UPDATE grants SET enabled=0 WHERE actor='reader'")
    },
  })
  assert.equal(e.result.status, 'DENIED')
  assert.equal(e.toolCalls, 1)
})
test('event ids deduplicate concurrent identical runs and reject reuse with new parameters', async () => {
  const s = await prepared()
  const results = await Promise.all(
    Array.from({ length: 8 }, () => run(s, 'operator', key, 'B-104', 'event-identical')),
  )
  assert.equal(new Set(results.map((r) => r.executionId)).size, 1)
  assert.equal(s.one('SELECT count(*) AS n FROM executions')?.n, 1)
  await assert.rejects(
    () => run(s, 'operator', key, 'B-105', 'event-identical'),
    /event_parameters_conflict/,
  )
})
test('two distinct events and concurrent commits produce one business operation and recover a lost response', async () => {
  const s = await prepared()
  const runs = await Promise.all(
    ['incoming-1', 'incoming-2'].map((e) => run(s, 'operator', key, 'B-104', e)),
  )
  assert.notEqual(runs[0].executionId, runs[1].executionId)
  const ps = runs.map((r) =>
    approved(s, { ...key, action: 'create_incident', executionId: r.executionId }),
  )
  const [first, second] = await Promise.all(
    ps.map((p, i) =>
      Promise.resolve().then(() =>
        commit(
          s,
          'operator',
          p.previewId,
          'create_incident',
          i === 0 ? 'timeout_after_commit' : undefined,
        ),
      ),
    ),
  )
  assert.equal(first.incidentId, second.incidentId)
  assert.equal(first.reconciled, true)
  assert.equal(second.reused, true)
  assert.equal(
    commit(s, 'operator', ps[0].previewId, 'create_incident').incidentId,
    first.incidentId,
  )
  assert.equal(s.one('SELECT count(*) AS n FROM operations')?.n, 1)
  assert.equal(
    s.one("SELECT count(*) AS n FROM incidents WHERE repo='atlas' AND fingerprint='LOCK-DRIFT'")?.n,
    1,
  )
})
test('unreconciled synthetic timeout is durably UNKNOWN and retry cannot create another incident', async () => {
  const s = await prepared()
  const r = await run(s, 'operator', key, 'B-104')
  const p = approved(s, { ...key, action: 'create_incident', executionId: r.executionId })
  const e = commit(s, 'operator', p.previewId, 'create_incident', 'unreconciled_timeout')
  assert.equal(e.status, 'UNKNOWN')
  assert.equal(commit(s, 'operator', p.previewId, 'create_incident').status, 'UNKNOWN')
  assert.equal(s.one('SELECT count(*) AS n FROM operations')?.n, 1)
})
test('changes require bound human authorization and reject expiry, tampering and stale scope', async () => {
  const s = await prepared()
  const unapproved = preview(s, 'operator', { ...key, action: 'disable' })
  assert.throws(
    () => commit(s, 'operator', unapproved.previewId, 'disable'),
    /explicit_approval_required/,
  )
  assert.throws(() => approveLocally(s, unapproved.previewId, 'wrong'), /approval_mismatch/)
  assert.throws(
    () => commit(s, 'reader', unapproved.previewId, 'disable'),
    /local_operator_required/,
  )
  const p = approved(s, { ...key, action: 'disable' })
  const q = approved(s, { ...key, action: 'scope', repositories: [] })
  commit(s, 'operator', q.previewId, 'scope')
  assert.throws(() => commit(s, 'operator', p.previewId, 'disable'), /stale_approval/)
  const expire = approved(s, { ...key, action: 'disable' })
  s.run('UPDATE approvals SET expires=0 WHERE id=?', expire.previewId)
  assert.throws(() => commit(s, 'operator', expire.previewId, 'disable'), /expired/)
  const invalid = approved(s, { ...key, action: 'disable' })
  const a = capability(s, key).artifact
  a.workflow.name = 'changed'
  s.run('UPDATE caps SET artifact=? WHERE id=?', JSON.stringify(a), key.capabilityId)
  assert.throws(() => commit(s, 'operator', invalid.previewId, 'disable'), /artifact_hash_mismatch/)
})
test('stale build invalidates incident approval; disable blocks future executions', async () => {
  const s = await prepared(),
    r = await run(s, 'operator', key, 'B-104')
  const p = approved(s, { ...key, action: 'create_incident', executionId: r.executionId })
  s.run("UPDATE builds SET version=2 WHERE id='B-104'")
  assert.throws(() => commit(s, 'operator', p.previewId, 'create_incident'), /stale_build/)
  assert.equal(s.one('SELECT count(*) AS n FROM operations')?.n, 0)
  const d = approved(s, { ...key, action: 'disable' })
  commit(s, 'operator', d.previewId, 'disable')
  assert.equal((await run(s, 'operator', key, 'B-105')).result.status, 'DENIED')
})
test('trace ownership, dependencies and closure isolate interleaved investigations', () => {
  const s = new Store(':memory:')
  const a = begin(s, 'reader', 'triage', 'B-101'),
    b = begin(s, 'demo', 'classify', 'B-102')
  assert.throws(() => trace(s, 'demo', a.traceId), /trace_unavailable/)
  assert.throws(
    () =>
      observe(s, 'reader', a.traceId, 'lookup_error_signature', {
        repo: 'atlas',
        fingerprint: 'TS2322',
      }),
    /unobserved_dependency/,
  )
  observe(s, 'reader', a.traceId, 'read_build', { buildId: 'B-101' })
  observe(s, 'demo', b.traceId, 'read_build', { buildId: 'B-102' })
  observe(s, 'reader', a.traceId, 'lookup_error_signature', {
    repo: 'atlas',
    fingerprint: 'TS2322',
  })
  complete(s, 'reader', a.traceId)
  const t = trace(s, 'operator', a.traceId)
  assert.deepEqual(t.observations[1].dependencies, [t.observations[0].seq])
  assert.equal(t.observations.length, 2)
  assert.throws(() => observe(s, 'reader', a.traceId, 'read_build', { buildId: 'B-101' }), /closed/)
  assert.equal(trace(s, 'operator', b.traceId).observations.length, 1)
  assert.throws(() => read(s, 'operator', 'other' as never, {}), /unknown_operation/)
})
test('restart preserves receipts, lifecycle, source observations and hash', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'myelin-restart-')), 'state.sqlite')
  const first = new Store(path)
  await prepare(first, 'triage')
  const r = await run(first, 'reader', key, 'B-105', 'restart')
  first.db.close()
  const second = new Store(path)
  assert.deepEqual(receipt(second, 'reader', r.executionId), r)
  assert.equal(capability(second, key).state, 'ACTIVE')
  assert.equal((await run(second, 'reader', key, 'B-105', 'restart')).executionId, r.executionId)
  assert.equal(trace(second, 'operator', source.source.traceId).observations.length, 3)
  second.db.close()
})
test('contract drift blocks an active workflow before dispatch', async () => {
  const s = await prepared(),
    c = capability(s, key)
  const { contentHash: _, ...body } = c.artifact
  body.toolContracts.read_build = 'changed-schema'
  const contentHash = hash(body)
  const report = { ...c.validation, digest: contentHash }
  s.run(
    'UPDATE caps SET artifact=?,digest=?,validation=? WHERE id=?',
    JSON.stringify({ ...body, contentHash }),
    contentHash,
    JSON.stringify(report),
    key.capabilityId,
  )
  const r = await run(s, 'operator', key, 'B-104')
  assert.equal(r.result.status, 'ESCALATED')
  assert.equal(r.reason, 'tool_contract_changed')
  assert.equal(r.toolCalls, 0)
})
test('authorization binds exact preview terms and rejects edited repository constraints', async () => {
  const s = await prepared(),
    p = approved(s, { ...key, action: 'scope', repositories: ['atlas'] })
  const changed = { ...p.details, scope: ['beacon'] }
  s.run('UPDATE approvals SET details=? WHERE id=?', JSON.stringify(changed), p.previewId)
  assert.throws(() => commit(s, 'operator', p.previewId, 'scope'), /approved_terms_changed/)
  assert.deepEqual(capability(s, key).scope, ['atlas'])
})

test('import preserves existing traces and original observation identities across databases', async () => {
  const s = new Store(':memory:')
  try {
    const local = begin(s, 'reader', 'triage', 'B-104')
    for (let i = 0; i < 5; i++)
      observe(s, 'reader', local.traceId, 'read_build', { buildId: 'B-104' })
    complete(s, 'reader', local.traceId)
    const previous = trace(s, 'reader', local.traceId)
    assert.ok(previous.observations.every((o) => o.schemaVersion === 1))
    await prepare(s, 'triage')
    assert.deepEqual(trace(s, 'reader', local.traceId), previous)
    assert.equal(
      hash(trace(s, 'operator', source.source.traceId)),
      source.artifact.provenance.traceHash,
    )
    await prepare(s, 'classify')
  } finally {
    s.db.close()
  }
})
test('compilation rechecks access for the actor and captured trace owner before any billable request', async () => {
  const s = new Store(':memory:')
  try {
    const { traceId } = begin(s, 'reader', 'classify', 'B-101')
    observe(s, 'reader', traceId, 'read_build', { buildId: 'B-101' })
    observe(s, 'reader', traceId, 'lookup_error_signature', {
      repo: 'atlas',
      fingerprint: 'TS2322',
    })
    complete(s, 'reader', traceId)
    for (const actor of ['reader', 'operator']) {
      s.run('UPDATE grants SET enabled=0 WHERE actor=? AND repo=?', actor, 'atlas')
      await assert.rejects(compile(s, 'operator', traceId), /repository_out_of_scope/)
      s.run('UPDATE grants SET enabled=1 WHERE actor=? AND repo=?', actor, 'atlas')
    }
    assert.equal(s.one('SELECT count(*) AS n FROM caps')?.n, 0)
  } finally {
    s.db.close()
  }
})

test('an escalation rechecks current access before returning evidence and persisting the receipt', async () => {
  const s = await prepared()
  try {
    const before = await run(s, 'reader', key, 'B-103')
    assert.equal(before.result.status, 'ESCALATED')
    let checks = 0
    const r = await run(s, 'reader', key, 'B-103', null, undefined, () => {
      // One session check on entry, then one per node, followed by the receipt transaction.
      if (++checks === before.steps.length + 2)
        s.run("UPDATE grants SET enabled=0 WHERE actor='reader' AND repo='atlas'")
    })
    assert.equal(r.result.status, 'DENIED')
    assert.equal(r.repo, null)
    assert.deepEqual(r.steps, [])
    assert.deepEqual(r.exception?.permittedNextSteps, ['request_authorized_review'])
    assert.deepEqual(receipt(s, 'reader', r.executionId).result, r.result)
  } finally {
    s.db.close()
  }
})

test('public review shares approved graphs and keeps operator traces and inactive candidates private', async () => {
  const s = new Store(':memory:')
  try {
    importCandidate(s, 'triage')
    assert.equal(panelData(s, 'demo').catalog.length, 0)
    assert.throws(() => panelData(s, 'demo', key), /capability_unavailable/)
    await prepare(s, 'triage')
    assert.equal(panelData(s, 'demo').selected?.state, 'ACTIVE')
    assert.equal(panelData(s, 'demo').source, null)
    assert.equal(panelData(s, 'operator').source?.traceId, source.source.traceId)
    s.run("UPDATE grants SET enabled=0 WHERE actor='demo'")
    assert.equal(panelData(s, 'demo').catalog.length, 0)
  } finally {
    s.db.close()
  }
})

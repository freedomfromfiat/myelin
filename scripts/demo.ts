import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { Store, id } from '../src/store.ts'
import { agent } from './agent.ts'
import { models } from '../src/ai.ts'
import { approveLocally } from '../src/approval.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'
const path = join(mkdtempSync(join(tmpdir(), 'myelin-demo-')), 'demo.sqlite')
const s = new Store(path),
  c = await connect({ db: path })
const workflowRuns: unknown[] = []
const live = process.argv.includes('--live')
try {
  let key = { capabilityId: 'cap_triage', version: 1 }
  for (const objective of ['triage', 'classify'] as const) {
    if (live) {
      const capture = await agent(
        c,
        objective === 'triage' ? 'B-101' : 'B-102',
        objective,
        models.baseline,
        id('live'),
        'capture',
      )
      const a = await c.call('compile_capability', { traceId: capture.traceId })
      key = { capabilityId: a.id, version: a.version }
      const validation = await c.call('validate_capability', key)
      assert.equal(validation.passed, true)
      const p = await c.call('preview_change', { ...key, action: 'activate' })
      // Dedicated disposable demo DB under OS operator control. The public MCP surface cannot grant this approval.
      approveLocally(s, p.previewId, p.digest)
      await c.call('activate_capability', { previewId: p.previewId })
      const workflowRun = {
        mode: 'live_model_compilation',
        source: capture.traceId,
        artifact: a,
        validation: validation.cases.length,
        validationReport: validation,
        observations: (await c.call('get_execution_trace', { traceId: capture.traceId }))
          .observations,
      }
      workflowRuns.push(workflowRun)
      console.log(JSON.stringify(workflowRun, null, 2))
    } else {
      await prepare(s, objective)
    }
  }
  key = { capabilityId: 'cap_triage', version: 1 }
  const incoming = JSON.parse(readFileSync('fixtures/incoming-events.json', 'utf8')).events
  const results = []
  for (const e of incoming) {
    const r = await c.call('run_capability', { ...key, buildId: e.buildId, eventId: e.id })
    const persisted = await c.call('get_execution_receipt', { executionId: r.executionId })
    assert.deepEqual(r.result, persisted.result)
    results.push(r)
  }
  assert.deepEqual(
    results.map((r) => r.result.status),
    ['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED', 'ESCALATED', 'DENIED'],
  )
  const replay = await c.call('run_capability', {
    ...key,
    buildId: incoming[0].buildId,
    eventId: incoming[0].id,
  })
  assert.equal(replay.executionId, results[0].executionId)
  const previews = await Promise.all(
    results
      .slice(0, 2)
      .map((r) =>
        c.call('preview_change', { ...key, action: 'create_incident', executionId: r.executionId }),
      ),
  )
  for (const p of previews) approveLocally(s, p.previewId, p.digest)
  const writes = await Promise.all(
    previews.map((p) => c.call('create_synthetic_incident', { previewId: p.previewId })),
  )
  assert.equal(writes[0].incidentId, writes[1].incidentId)
  const changed = await c.call('run_capability', {
    ...key,
    buildId: 'B-104',
    eventId: 'after-incident-open',
  })
  assert.equal(changed.result.action, 'LINK_INCIDENT')
  const p = await c.call('preview_change', { ...key, action: 'scope', repositories: ['beacon'] })
  approveLocally(s, p.previewId, p.digest)
  await c.call('change_scope', { previewId: p.previewId })
  const denied = await c.call('run_capability', { ...key, buildId: 'B-104' })
  assert.equal(denied.result.status, 'DENIED')
  const summary = {
    surface: 'Real MCP client through private stdio',
    compilation: live
      ? 'new Responses API generation'
      : 'replay of archived model artifacts, independently revalidated',
    database: path,
    results: results.map((r) => ({
      build: r.buildId,
      status: r.result.status,
      action: r.result.action,
      workerCalls: r.workerModelCalls,
      receipt: r.executionId,
    })),
    eventDeduplicated: replay.executionId === results[0].executionId,
    businessOperations: s.one('SELECT count(*) AS n FROM operations')?.n,
    currentState: changed.result,
    scopeChange: denied.result.status,
  }
  console.log(JSON.stringify(summary, null, 2))
  if (process.argv.includes('--evidence')) {
    const { database: _, ...exported } = summary
    writeFileSync(
      live ? 'evidence/live-mcp-demo.json' : 'evidence/demo.json',
      JSON.stringify(live ? { ...exported, workflowRuns } : exported, null, 2) + '\n',
    )
  }
} finally {
  await c.close()
  s.db.close()
}

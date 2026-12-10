import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store, hash, now } from '../src/store.ts'
import { importTrace } from './replay.ts'
import { connect } from './client.ts'
import { approveLocally } from '../src/approval.ts'
import { usageRows } from '../src/ai.ts'

const captured = JSON.parse(readFileSync('evidence/hosted-mcp.json', 'utf8'))
assert.equal(captured.surface, 'OpenAI Responses API hosted MCP client')
assert.ok(captured.source.closed)
assert.equal(captured.calls.filter((c: { status: string }) => c.status === 'completed').length, 5)
const db = join(mkdtempSync(join(tmpdir(), 'myelin-hosted-path-')), 'state.sqlite')
const store = new Store(db)
store.tx(() => importTrace(store, captured.source))
const mcp = await connect({ db })
try {
  const traceId = captured.source.traceId
  assert.equal(hash(await mcp.call('get_execution_trace', { traceId })), hash(captured.source))
  const artifact = await mcp.call('compile_capability', { traceId })
  assert.equal(artifact.provenance.traceHash, hash(captured.source))
  const key = { capabilityId: artifact.id, version: artifact.version }
  const validation = await mcp.call('validate_capability', key)
  assert.equal(validation.passed, true)
  const p = await mcp.call('preview_change', { ...key, action: 'activate' })
  approveLocally(store, p.previewId, p.digest)
  const activation = await mcp.call('activate_capability', { previewId: p.previewId })
  const receipts = []
  for (const [buildId, status, action] of [
    ['B-104', 'SUCCEEDED', 'RECOMMEND_OPEN'],
    ['B-105', 'SUCCEEDED', 'LINK_INCIDENT'],
    ['B-103', 'ESCALATED', null],
    ['B-106', 'DENIED', null],
  ] as const) {
    const r = await mcp.call('run_capability', {
      ...key,
      buildId,
      eventId: 'hosted-trace-' + buildId,
    })
    const saved = await mcp.call('get_execution_receipt', { executionId: r.executionId })
    assert.deepEqual(saved, r)
    assert.equal(r.result.status, status)
    assert.equal(r.result.action, action)
    assert.equal(r.workerModelCalls, 0)
    receipts.push(saved)
  }
  const evidence = {
    at: now(),
    upstream: 'Synthetic CI',
    captureSurface: captured.surface,
    captureResponse: captured.responseId,
    traceId,
    traceHash: hash(captured.source),
    compilationSurface:
      'Operator stdio MCP in a fresh isolated database containing the exact captured trace',
    approval: 'Local test operator approved the preview in the disposable database',
    artifact,
    compilationUsage: usageRows(artifact.provenance.usageRun),
    validation,
    activation,
    receipts,
  }
  writeFileSync('evidence/hosted-trace-to-execution.json', JSON.stringify(evidence, null, 2) + '\n')
  console.log(
    JSON.stringify({
      traceId,
      version: artifact.version,
      nodes: artifact.workflow.nodes.length,
      checks: validation.cases.length,
      receipts: receipts.map((r) => [r.buildId, r.result.status]),
    }),
  )
} finally {
  await mcp.close()
  store.db.close()
}

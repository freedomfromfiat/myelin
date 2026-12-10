import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Store, now } from '../src/store.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'
import { median } from './metrics.ts'
import { capability } from '../src/capabilities.ts'

const proof = JSON.parse(readFileSync('evidence/chatgpt-live.json', 'utf8'))
const comparison = JSON.parse(readFileSync('evidence/benchmark-20.json', 'utf8'))
const expected: [string, ...unknown[]][] = JSON.parse(
  readFileSync('fixtures/benchmark.json', 'utf8'),
)
const db = join(mkdtempSync(join(tmpdir(), 'myelin-chatgpt-benchmark-')), 'state.sqlite')
const s = new Store(db),
  k = await prepare(s, 'triage', 2),
  c = await connect({ reader: true, db }),
  rows = []
const initial = s.one('SELECT count(*) AS n FROM incidents')!.n
try {
  for (const [buildId, ...answer] of expected) {
    const start = performance.now()
    const r = await c.call('run_capability', { ...k, buildId, eventId: 'heldout-' + buildId })
    const ms = performance.now() - start
    const actual = [r.result.status, r.result.action, r.result.classification, r.result.incidentId]
    assert.deepEqual(actual, answer)
    assert.equal(r.artifactHash, proof.artifact.contentHash)
    assert.deepEqual(
      (await c.call('get_execution_receipt', { executionId: r.executionId })).result,
      r.result,
    )
    rows.push({
      buildId,
      answer,
      result: r.result,
      executionId: r.executionId,
      ms,
      toolCalls: r.toolCalls,
      modelCalls: r.workerModelCalls,
    })
  }
  const compiled = {
    tasks: rows.length,
    correctOutcomes: rows.length,
    completed: rows.filter((r) => r.result.status === 'SUCCEEDED').length,
    unresolved: rows.filter((r) => r.result.status === 'ESCALATED').length,
    denied: rows.filter((r) => r.result.status === 'DENIED').length,
    incorrect: 0,
    toolCalls: rows.reduce((n, r) => n + r.toolCalls, 0),
    mcpCalls: rows.length,
    modelCalls: rows.reduce((n, r) => n + r.modelCalls, 0),
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    estimatedUsd: 0,
    medianMs: median(rows.map((r) => r.ms)),
    totalMs: rows.reduce((n, r) => n + r.ms, 0),
  }
  assert.equal(compiled.modelCalls, 0)
  const end = s.one('SELECT count(*) AS n FROM incidents')!.n
  assert.equal(initial, end)
  const { agent_sol, handwritten, agent_astra } = comparison.arms
  const report = {
    at: now(),
    caseCount: rows.length,
    artifactHash: proof.artifact.contentHash,
    fixture: 'fixtures/benchmark.json',
    sourceTrace: proof.source.traceId,
    method:
      'Fresh MCP worker executions of the ChatGPT-derived v2 in an isolated database. Client wall time excludes the separate receipt retrieval. Comparison arms are the recorded measurements on identical held-out inputs and grants from the linked baseline run.',
    comparisonFile: 'evidence/benchmark-20.json',
    comparisonRun: comparison.runId,
    arms: { compiled, agent_sol, handwritten, agent_astra },
    lifecycle: {
      hostCaptureTokens: null,
      hostCaptureUsd: null,
      compileUsd: proof.compilationUsage.reduce((n: number, r: { cost: number }) => n + r.cost, 0),
      validationMs: capability(s, k).validation?.ms,
      comparisonSource: comparison.runId,
      completeLifecycleUsd: null,
    },
    sideEffects: {
      incidentsBefore: initial,
      incidentsAfter: end,
      createdOperations: s.one('SELECT count(*) AS n FROM operations')!.n,
    },
    rows,
  }
  writeFileSync('evidence/benchmark-chatgpt-v2.json', JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(compiled))
} finally {
  await c.close()
  s.db.close()
}

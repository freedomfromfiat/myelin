import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/store.ts'
import type { Assessment } from '../src/assessment.ts'
import { Investigation } from '../src/exception.ts'
import { usageRows } from '../src/ai.ts'
import { capability } from '../src/capabilities.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'

const source = JSON.parse(readFileSync('evidence/benchmark-20.json', 'utf8'))
const fixtures: [string, ...unknown[]][] = JSON.parse(
  readFileSync('fixtures/benchmark.json', 'utf8'),
)
const db = join(
  mkdtempSync(join(tmpdir(), 'myelin-routed-')),
  'isolated.sqlite',
)
const s = new Store(db),
  key = await prepare(s, 'triage'),
  c = await connect({ db })
assert.equal(capability(s, key).artifact.contentHash, source.artifactHash)
const rows: {
  buildId: string
  expected: unknown[]
  executionId: string
  result: Assessment
  workerCalls: number
  domainReads: number
  wallMs: number
}[] = []
const reviews: (ReturnType<typeof Investigation.parse> & {
  wallMs: number
  replayReused: boolean
})[] = []
const usage: ReturnType<typeof usageRows> = []
try {
  for (const [buildId, ...expected] of fixtures) {
    const start = performance.now()
    const r = await c.call('run_capability', {
      ...key,
      buildId,
      eventId: 'routed-' + buildId,
    })
    assert.deepEqual(
      [
        r.result.status,
        r.result.action,
        r.result.classification,
        r.result.incidentId,
      ],
      expected,
    )
    const wallMs = performance.now() - start
    rows.push({
      buildId,
      expected,
      executionId: r.executionId,
      result: r.result,
      workerCalls: r.workerModelCalls,
      domainReads: r.toolCalls,
      wallMs,
    })
    if (r.result.status === 'ESCALATED') {
      const t = performance.now()
      const a = Investigation.parse(
        await c.call('investigate_exception', {
          executionId: r.executionId,
        }),
      )
      assert.equal(a.status, 'ESCALATED')
      assert.equal(a.evidence.buildId, buildId)
      assert.equal(a.evidence.catalogMatch, false)
      assert.equal(a.executionId, r.executionId)
      const [u] = usageRows(
        s.one(
          'SELECT run FROM investigations WHERE execution=?',
          r.executionId,
        )!.run,
      )
      assert.equal(u.response, a.responseId)
      const ms = performance.now() - t
      const replay = await c.call('investigate_exception', {
        executionId: r.executionId,
      })
      assert.equal(replay.responseId, a.responseId)
      reviews.push({ ...a, wallMs: ms, replayReused: true })
      usage.push(u)
    }
  }
  const fallbackUsd = usage.reduce((x, r) => x + r.cost, 0)
  const oneTime = source.lifecycle.oneTime,
    fixed = oneTime.captureUsd + oneTime.compileUsd
  const input = usage.reduce((x, r) => x + r.usage.input_tokens, 0),
    output = usage.reduce((x, r) => x + r.usage.output_tokens, 0)
  const lifecycleUsd = fixed + fallbackUsd
  const initial = JSON.parse(readFileSync('fixtures/upstream.json', 'utf8'))
    .incidents.length
  assert.equal(s.one('SELECT count(*) AS n FROM incidents')!.n, initial)
  assert.equal(s.one('SELECT count(*) AS n FROM operations')!.n, 0)
  const count = (status: string) =>
    rows.filter((row) => row.result.status === status).length
  const completed = count('SUCCEEDED')
  const report = {
    at: new Date().toISOString(),
    revision: execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim(),
    command: 'node scripts/frontier-routing.ts',
    method:
      'Original v1 graph and historical once-only capture and compile charges; fresh run of all 20 cases in an isolated on-disk database. Each unknown triggers one real evidence-bound Astra review at medium effort. Independent oracle scores the original tasks. Advisory reviews deliberately leave unknowns unresolved. Compared with the general triage-agent reruns in the original report.',
    fixture: source.fixture,
    artifactHash: source.artifactHash,
    matched: rows.length,
    completed,
    denied: count('DENIED'),
    unresolved: count('ESCALATED'),
    incorrect: fixtures.length - rows.length,
    completedFallbackTasks: reviews.filter((r) =>
      ['SUCCEEDED'].includes(r.status),
    ).length,
    workerCalls: rows.reduce((n, r) => n + r.workerCalls, 0),
    fixedUsd: fixed,
    fallbackUsd,
    lifecycleUsd,
    modelCalls:
      oneTime.captureModelCalls + oneTime.compileModelCalls + usage.length,
    billedTokens: oneTime.inputTokens + oneTime.outputTokens + input + output,
    completedPer1000Tokens:
      (1000 * completed) /
      (oneTime.inputTokens + oneTime.outputTokens + input + output),
    relativeLifecycleSavings:
      1 - lifecycleUsd / source.arms.agent_sol.estimatedUsd,
    modelComparison:
      'gpt-6.2-sol low baseline; gpt-6.2-astra medium compilation and medium bounded review',
    inputTokens: input,
    outputTokens: output,
    cached: usage.reduce(
      (n, u) => n + u.usage.input_tokens_details.cached_tokens,
      0,
    ),
    rows,
    reviews,
    usage,
  }
  writeFileSync(
    'evidence/routed-lifecycle.json',
    JSON.stringify(report, null, 2) + '\n',
  )
  console.log(
    JSON.stringify({
      fallbackUsd,
      lifecycleUsd,
      savings: report.relativeLifecycleSavings,
      calls: report.modelCalls,
      tokenEfficiency: report.completedPer1000Tokens,
    }),
  )
} finally {
  await c.close()
  s.db.close()
}

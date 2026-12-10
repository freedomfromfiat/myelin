import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, capability } from '../src/capabilities.ts'
import { approveLocally, commit, preview } from '../src/approval.ts'
import { Store } from '../src/store.ts'
import { prepare } from './replay.ts'

const fixture: [string, ...unknown[]][] = JSON.parse(
  readFileSync('fixtures/benchmark.json', 'utf8'),
)
const path = join(
  mkdtempSync(join(tmpdir(), 'myelin-resilience-')),
  'state.sqlite',
)
let s = new Store(path)
const key = await prepare(s, 'triage', 2),
  classifier = await prepare(s, 'classify')
const initial = s.one('SELECT count(*) AS n FROM incidents')!.n
async function pool<T>(
  count: number,
  concurrency: number,
  task: (i: number) => Promise<T>,
) {
  let cursor = 0
  const values: T[] = []
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < count) {
        const i = cursor++
        values[i] = await task(i)
      }
    }),
  )
  return values
}
const start = performance.now()
const storm = await pool(1000, 32, () =>
  run(s, 'operator', key, 'B-104', 'duplicate-build-event'),
)
const stormWallMs = performance.now() - start
const receiptIds = new Set(storm.map((r) => r.executionId))
assert.equal(receiptIds.size, 1)
assert.equal(s.one('SELECT count(*) AS n FROM executions')!.n, 1)
const independent = await pool(100, 16, (i) =>
  run(s, 'operator', key, 'B-104', 'separate-event-' + i),
)
const approvals = independent.map((r) => {
  const p = preview(s, 'operator', {
    ...key,
    action: 'create_incident',
    executionId: r.executionId,
  })
  approveLocally(s, p.previewId, p.digest)
  return p.previewId
})
const applied = approvals.map((p, i) =>
  commit(
    s,
    'operator',
    p,
    'create_incident',
    i === 0 ? 'timeout_after_commit' : undefined,
  ),
)
const unique = new Set(applied.map((r) => r.incidentId))
assert.equal(unique.size, 1)
assert.equal(applied[0].reconciled, true)
s.db.close()
s = new Store(path)
const persisted = {
  incidents: s.one('SELECT count(*) AS n FROM incidents')!.n,
  operations: s.one('SELECT count(*) AS n FROM operations')!.n,
  writeReceipts: s.one(
    "SELECT count(*) AS n FROM change_receipts WHERE action='create_incident'",
  )!.n,
}
assert.equal(persisted.incidents, initial + 1)
assert.equal(persisted.operations, 1)
assert.equal(persisted.writeReceipts, 100)
s.run(
  'UPDATE grants SET enabled=0 WHERE actor=? AND repo=?',
  'operator',
  'atlas',
)
assert.throws(
  () => commit(s, 'operator', approvals[0], 'create_incident'),
  /repository_out_of_scope/,
)
await assert.rejects(
  () => run(s, 'operator', key, 'B-104', 'duplicate-build-event'),
  /repository_out_of_scope/,
)
const denied = await run(s, 'operator', key, 'B-104', 'revoked-new')
assert.equal(denied.result.status, 'DENIED')
assert.equal(s.one('SELECT count(*) AS n FROM operations')!.n, 1)
s.db.close()
s = new Store(':memory:')
const tri = await prepare(s, 'triage', 2),
  cl = await prepare(s, 'classify')
const classifyRows = []
for (const [build, ...expected] of fixture) {
  const result = await run(s, 'reader', cl, build)
  const want =
    expected[0] === 'SUCCEEDED'
      ? [expected[0], 'CLASSIFY', expected[2], null]
      : [expected[0], null, null, null]
  assert.deepEqual(Object.values(result.result), want)
  assert.ok(!result.steps.some((x) => x.op === 'find_existing_incident'))
  classifyRows.push({
    build,
    expected: want,
    result: result.result,
    domainReads: result.toolCalls,
  })
}
const groups = Object.fromEntries(
  ['SUCCEEDED', 'DENIED', 'ESCALATED'].map((k) => [
    k,
    fixture.filter((f) => f[1] === k),
  ]),
)
const mixes = []
for (const unfamiliar of [0, 5, 15, 40, 80]) {
  const total = 100,
    denials = 10
  const observed: Record<string, number> = {}
  let workerCalls = 0
  for (let i = 0; i < total; i++) {
    const group =
      i < unfamiliar
        ? 'ESCALATED'
        : i < unfamiliar + denials
          ? 'DENIED'
          : 'SUCCEEDED'
    const [build, ...expected] = groups[group][i % groups[group].length]
    const r = await run(s, 'reader', tri, build, 'mix-' + unfamiliar + '-' + i)
    assert.deepEqual(Object.values(r.result), expected)
    observed[r.result.status] = (observed[r.result.status] || 0) + 1
    workerCalls += r.workerModelCalls
  }
  mixes.push({ tasks: total, unfamiliar, observed, workerCalls })
}
const report = {
  at: new Date().toISOString(),
  revision: execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  command: 'node scripts/frontier-resilience.ts',
  method:
    'Isolated databases, no API credentials. Repeated event calls interleave on a single connection. The separate cross-thread test races six SQLite connections. All scoped reviews are authorized locally in the fixture. The 100 commits execute serially. Classification expectations are independently derived from the held-out labels and classification-only objective. Mixes reuse held-out IDs, with new event identities and fresh reads.',
  storm: {
    calls: storm.length,
    concurrency: 32,
    receipts: receiptIds.size,
    wallMs: stormWallMs,
  },
  differentEvents: {
    count: independent.length,
    distinctEvents: new Set(independent.map((r) => r.eventId)).size,
    uniqueIncidentIds: unique.size,
    initialIncidents: initial,
    ...persisted,
    duplicateEffects: persisted.incidents - initial - 1,
    reconciledAfterTimeout: applied[0].reconciled,
  },
  afterRevocation: {
    newRun: denied.result.status,
    completedWrites: 0,
    replayAndWriteRejected: true,
  },
  classify: {
    hash: capability(s, cl).artifact.contentHash,
    matched: classifyRows.length,
    rows: classifyRows,
  },
  mixes,
}
writeFileSync(
  'evidence/frontier-resilience.json',
  JSON.stringify(report, null, 2) + '\n',
)
console.log(
  JSON.stringify({
    storm: report.storm,
    events: report.differentEvents,
    classify: classifyRows.length,
    mixes: mixes.length,
  }),
)
s.db.close()

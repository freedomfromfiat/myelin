import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  statSync,
  existsSync,
  writeFileSync,
} from 'node:fs'
import { cpus, totalmem, tmpdir, platform, release } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { run } from '../src/capabilities.ts'
import { Store, canonical } from '../src/store.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'
import { programmed } from './programmed.ts'

const tag = process.argv[2] || 'initial'
assert.match(tag, /^[a-z0-9-]+$/)
const fixture: [string, ...unknown[]][] = JSON.parse(
  readFileSync('fixtures/benchmark.json', 'utf8'),
)
const root = mkdtempSync(join(tmpdir(), 'myelin-scale-'))
const raw = [
  'arm,n,concurrency,index,build,status,matched,ms,reads,workerCalls',
]
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim()
function quantile(sorted: number[], p: number) {
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]
}
async function scenario(
  n: number,
  concurrency: number,
  arm: 'runtime' | 'mcp' | 'handwritten',
  profile = false,
) {
  const db = join(root, [arm, n, concurrency, profile].join('-') + '.sqlite')
  const s = new Store(db)
  const k = await prepare(s, 'triage', 2)
  const c = arm === 'runtime' ? null : await connect({ reader: true, db })
  const timings: Record<string, { calls: number; ms: number }> = {}
  if (profile) {
    for (const method of ['one', 'run', 'all'] as const) {
      const original = s[method].bind(s)
      Object.assign(s, {
        [method]: (sql: string, ...args: any[]) => {
          const start = performance.now()
          try {
            return (original as Function)(sql, ...args)
          } finally {
            const key = sql.includes('FROM caps')
              ? 'capability reads'
              : sql.includes('FROM grants')
                ? 'actor authorization'
                : sql.includes('INSERT INTO executions')
                  ? 'receipt insert'
                  : sql.includes('FROM executions')
                    ? 'dedup lookup'
                    : 'domain and other SQL'
            const t = (timings[key] ??= { calls: 0, ms: 0 })
            t.calls++
            t.ms += performance.now() - start
          }
        },
      })
    }
  }
  const durations: number[] = [],
    outcomes: Record<string, number> = {}
  let next = 0,
    correct = 0,
    calls = 0,
    reads = 0
  const rssStart = process.memoryUsage.rss(),
    initialCpu = process.cpuUsage()
  let peak = rssStart
  const start = performance.now()
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < n) {
        const i = next++,
          [buildId, ...expected] = fixture[i % fixture.length]
        const eventId = 'scale-' + i
        const t = performance.now()
        const r =
          arm === 'runtime'
            ? await run(s, 'reader', k, buildId, eventId)
            : arm === 'mcp'
              ? await c!.call('run_capability', { ...k, buildId, eventId })
              : await programmed(c!, buildId)
        const ms = performance.now() - t
        durations.push(ms)
        const x = r.result,
          matches =
            canonical([x.status, x.action, x.classification, x.incidentId]) ===
            canonical(expected)
        const worker = 'workerModelCalls' in r ? Number(r.workerModelCalls) : 0
        calls += worker
        reads += r.toolCalls
        correct += Number(matches)
        outcomes[x.status] = (outcomes[x.status] || 0) + 1
        if (i % 64 === 0) peak = Math.max(peak, process.memoryUsage.rss())
        raw.push(
          [
            arm,
            n,
            concurrency,
            i,
            buildId,
            x.status,
            Number(matches),
            ms.toFixed(4),
            r.toolCalls,
            worker,
          ].join(','),
        )
      }
    }),
  )
  const wallMs = performance.now() - start,
    cpu = process.cpuUsage(initialCpu)
  await c?.close()
  durations.sort((a, b) => a - b)
  s.db.close()
  const reopened = new Store(db)
  const stored = reopened.one('SELECT count(*) AS n FROM executions')!.n
  const ops = reopened.one('SELECT count(*) AS n FROM operations')!.n
  const incidentIds = reopened
    .all('SELECT id FROM incidents ORDER BY id')
    .map((r) => r.id)
  for (const [b, ...e] of fixture) {
    if (arm === 'handwritten') continue
    const row = reopened.one(
      "SELECT count(*) AS n FROM executions WHERE build=? AND json_extract(receipt,'$.result.status') IS ? AND json_extract(receipt,'$.result.action') IS ? AND json_extract(receipt,'$.result.classification') IS ? AND json_extract(receipt,'$.result.incidentId') IS ?",
      b,
      ...(e as (string | null)[]),
    )
    assert.equal(row!.n, n / fixture.length)
  }
  const diskBytes = ['', '-wal', '-shm']
    .map((s) => db + s)
    .filter((p) => existsSync(p))
    .reduce((n, p) => n + statSync(p).size, 0)
  assert.equal(correct, n)
  assert.equal(calls, 0)
  assert.equal(ops, 0)
  assert.equal(incidentIds.length, 2)
  assert.equal(stored, arm === 'handwritten' ? 0 : n)
  reopened.db.close()
  return {
    arm,
    n,
    concurrency,
    profile,
    wallMs,
    perSecond: (n * 1000) / wallMs,
    medianMs: quantile(durations, 0.5),
    p95Ms: quantile(durations, 0.95),
    p99Ms: quantile(durations, 0.99),
    cpuUserMs: cpu.user / 1000,
    cpuSystemMs: cpu.system / 1000,
    rssStart,
    sampledPeakRss: peak,
    diskBytes,
    correct,
    incorrect: n - correct,
    outcomes,
    domainReads: reads,
    workerCalls: calls,
    persistedReceipts: stored,
    incidentIds,
    businessOperations: ops,
    sqlProfile: timings,
  }
}
const rows = []
for (const [n, c] of [
  [100, 1],
  [1000, 1],
  [1000, 4],
  [1000, 16],
  [1000, 64],
]) {
  const r = await scenario(n, c, 'runtime')
  rows.push(r)
  console.log(r.arm, r.n, r.concurrency, r.perSecond.toFixed(1))
}
const best = rows
  .filter((r) => r.n === 1000)
  .sort((a, b) => b.perSecond - a.perSecond)[0].concurrency
for (const task of [
  [10000, best, 'runtime'],
  [1000, 1, 'handwritten'],
  [1000, 1, 'mcp'],
] as const) {
  const [n, c, arm] = task
  const r = await scenario(n, c, arm)
  rows.push(r)
  console.log(r.arm, r.n, r.concurrency, r.perSecond.toFixed(1))
}
rows.push(await scenario(100, 1, 'runtime', true))
const rawFile = 'evidence/runtime-' + tag + '-samples.csv.gz'
writeFileSync(rawFile, gzipSync(raw.join('\n') + '\n'))
writeFileSync(
  'evidence/runtime-' + tag + '.json',
  JSON.stringify(
    {
      at: new Date().toISOString(),
      revision,
      command: 'node scripts/frontier-runtime.ts ' + tag,
      environment: {
        node: process.version,
        os: platform() + ' ' + release(),
        cpu: cpus()[0].model,
        logicalCpus: cpus().length,
        ramBytes: totalmem(),
      },
      method:
        'Independent on-disk SQLite databases. Twenty distinct held-out fixtures repeated in a fixed balanced sequence. Every evaluation has a new event ID; all compiled receipts independently queried after reopening. Direct runtime excludes transport. Matched serial MCP and handwritten arms include local stdio. CPU and sampled RSS are for the harness, excluding its child MCP server. Wall time includes in-process observation overhead. Nearest-rank quantiles. Final 10k uses highest throughput at 1k. No external performance or model service was load tested.',
      rawFile,
      rows,
    },
    null,
    2,
  ) + '\n',
)

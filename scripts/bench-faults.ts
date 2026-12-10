import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store, id, canonical, now } from '../src/store.ts'
import { models, usageRows } from '../src/ai.ts'
import { agent } from './agent.ts'
import { connect } from './client.ts'
import { prepare } from './replay.ts'
import { programmed } from './programmed.ts'
const cases = JSON.parse(readFileSync('fixtures/benchmark-faults.json', 'utf8')),
  rows = []
const runId = id('fault')
for (const f of cases) {
  const db = join(mkdtempSync(join(tmpdir(), 'myelin-fault-')), 'state.sqlite'),
    s = new Store(db),
    k = await prepare(s, 'triage')
  const faults: Record<string, () => unknown> = {
    incident_closed: () => s.run("DELETE FROM incidents WHERE id='I-71'"),
    incident_created: () => s.run("INSERT INTO incidents VALUES('I-fault','atlas','LOCK-DRIFT')"),
    permission_revoked: () =>
      s.run("UPDATE grants SET enabled=0 WHERE actor='reader' AND repo='atlas'"),
    catalog_entry_removed: () => s.run("DELETE FROM signatures WHERE fingerprint='TS2322'"),
  }
  faults[f.fault]()
  const c = await connect({ reader: true, db }),
    run = runId + '-' + f.fault
  try {
    const a = await agent(c, f.build, 'triage', models.baseline, run, 'fault_baseline')
    const start = performance.now(),
      b = await c.call('run_capability', { ...k, buildId: f.build, eventId: 'fault-' + f.fault })
    const ms = performance.now() - start,
      p = await programmed(c, f.build)
    for (const [arm, result, time, toolCalls, modelCalls] of [
      ['agent_sol', a.result, a.ms, a.toolsUsed, a.turns],
      ['compiled', b.result, ms, b.toolCalls, b.workerModelCalls],
      ['handwritten', p.result, p.ms, p.toolCalls, 0],
    ] as const) {
      const tuple = [result.status, result.action, result.classification, result.incidentId]
      rows.push({
        fault: f.fault,
        build: f.build,
        arm,
        expected: f.expected,
        actual: tuple,
        correct: canonical(tuple) === canonical(f.expected),
        ms: time,
        toolCalls,
        modelCalls,
      })
    }
  } finally {
    await c.close()
    s.db.close()
  }
}
const usage = usageRows().filter((x) => String(x.run).startsWith(runId))
const summary = {
  at: now(),
  runId,
  method:
    'Each fault changes a fresh isolated SQLite fixture before any arm runs. All arms see the same changed state.',
  rows,
  usage,
  correct: rows.filter((x) => x.correct).length,
  total: rows.length,
}
writeFileSync('evidence/benchmark-faults.json', JSON.stringify(summary, null, 2) + '\n')
console.log(summary.correct + '/' + summary.total + ' arm/case outcomes matched')

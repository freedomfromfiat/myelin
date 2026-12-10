import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/store.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'
const db = join(mkdtempSync(join(tmpdir(), 'myelin-phases-')), 'state.sqlite')
const s = new Store(db)
const phases: { name: string; ms: number }[] = []
async function measured<T>(name: string, work: () => Promise<T>) {
  const t = performance.now(),
    result = await work()
  phases.push({ name, ms: performance.now() - t })
  return result
}
const key = await measured(
  'Import, independent validation and local fixture approval',
  () => prepare(s, 'triage', 2),
)
const c = await measured('Start local MCP process and initialize', () =>
  connect({ reader: true, db }),
)
try {
  await measured('First tools/list', () => c.list())
  await measured('Second tools/list on same connection', () => c.list())
  const { traceId } = await measured('Begin durable trace', () =>
    c.call('begin_trace', { objective: 'triage', buildId: 'B-101' }),
  )
  const b = await measured('Read build and record observation', () =>
    c.call('read_build', { traceId, buildId: 'B-101' }),
  )
  const args = { traceId, repo: b.repo, fingerprint: b.fingerprint }
  await measured('Lookup signature and record observation', () =>
    c.call('lookup_error_signature', args),
  )
  await measured('Read incident and record observation', () =>
    c.call('find_existing_incident', args),
  )
  await measured('Seal trace', () => c.call('complete_trace', { traceId }))
  const results = []
  for (const [id, buildId] of [
    ['known', 'B-104'],
    ['duplicate', 'B-104'],
    ['unknown', 'B-103'],
    ['denied', 'B-106'],
  ]) {
    const r = await measured('Execute ' + id, () =>
      c.call('run_capability', { ...key, buildId, eventId: buildId }),
    )
    const stored = await measured('Read persisted receipt ' + id, () =>
      c.call('get_execution_receipt', { executionId: r.executionId }),
    )
    results.push({
      id,
      buildId,
      executionId: r.executionId,
      status: stored.result.status,
      workerCalls: r.workerModelCalls,
    })
  }
  const compiled = JSON.parse(
    readFileSync('evidence/chatgpt-live.json', 'utf8'),
  )
  const times = compiled.source
  writeFileSync(
    'evidence/phase-profile.json',
    JSON.stringify(
      {
        command: 'node scripts/frontier-phases.ts',
        revision: execFileSync('git', ['rev-parse', 'HEAD'], {
          encoding: 'utf8',
        }).trim(),
        at: new Date().toISOString(),
        method:
          'Single wall-clock observations in an isolated SQLite database over local MCP. No model key. Archived ChatGPT capture interval includes the host between first and last trace timestamps. SQL timing and tail distributions are in the stress run. Request and retry costs are in the original and routed ledgers.',
        phases,
        results,
        actualChatgptCaptureMs:
          Date.parse(times.closed) - Date.parse(times.created),
        actualV2CompilerMs: compiled.compilationUsage[0].ms,
        actualV2CompilerUsd: compiled.compilationUsage[0].cost,
        actualV2ValidationMs: compiled.validation.ms,
      },
      null,
      2,
    ) + '\n',
  )
} finally {
  await c.close()
  s.db.close()
}

import { readFileSync } from 'node:fs'
import { type Artifact } from '../src/compiler.ts'
import { hash, insist, type Store } from '../src/store.ts'
import { trace } from '../src/tools.ts'
import { checkGraph } from '../src/ir.ts'
import { capability, currentContracts, validate } from '../src/capabilities.ts'
import { approveLocally, commit, preview } from '../src/approval.ts'
export function importTrace(s: Store, t: ReturnType<typeof trace>) {
  if (!s.one('SELECT id FROM traces WHERE id=?', t.traceId)) {
    s.run(
      'INSERT INTO traces VALUES(?,?,?,?,?,?)',
      t.traceId,
      t.actor,
      t.objective,
      t.buildId,
      t.created,
      t.closed,
    )
    for (const o of t.observations)
      s.run(
        'INSERT INTO observations(origin_seq,trace,op,contract,args,result,deps,outcome,at,ms,schema_version) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        o.seq,
        t.traceId,
        o.op,
        o.contract,
        JSON.stringify(o.args),
        JSON.stringify(o.result),
        JSON.stringify(o.dependencies),
        o.outcome,
        o.at,
        o.durationMs,
        o.schemaVersion ?? null,
      )
  }
  insist(hash(trace(s, 'operator', t.traceId)) === hash(t), 'stored_trace_integrity')
}
export function importCandidate(s: Store, objective: 'triage' | 'classify', version: 1 | 2 = 1) {
  insist(version === 1 || objective === 'triage', 'unsupported_recorded_version')
  const path =
    version === 2 ? '../evidence/chatgpt-live.json' : '../evidence/cap_' + objective + '-v1.json'
  const file = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
  const { contentHash, ...body } = file.artifact as Artifact
  insist(
    body.id === 'cap_' + objective &&
      body.version === version &&
      hash(body) === contentHash &&
      hash(file.source) === body.provenance.traceHash,
    'evidence_integrity',
  )
  currentContracts(file.artifact)
  checkGraph(
    body.workflow,
    file.source.observations.map((o: { op: string }) => o.op),
  )
  const k = { capabilityId: body.id, version: body.version }
  s.tx(() => {
    const t = file.source
    importTrace(s, t)
    if (!s.one('SELECT id FROM caps WHERE id=? AND version=?', body.id, body.version))
      s.run(
        'INSERT INTO caps VALUES(?,?,?,?,?,?,?,1)',
        body.id,
        body.version,
        JSON.stringify(file.artifact),
        contentHash,
        'DRAFT',
        null,
        '["atlas"]',
      )
    insist(capability(s, k).artifact.contentHash === contentHash, 'immutable_version_conflict')
  })
  return k
}
export async function prepare(s: Store, objective: 'triage' | 'classify', version: 1 | 2 = 1) {
  const k = importCandidate(s, objective, version)
  if (capability(s, k).state === 'DRAFT') {
    const v = await validate(s, 'operator', k)
    insist(v.passed, 'independent_validation_failed')
  }
  if (capability(s, k).state === 'VALIDATED') {
    const p = preview(s, 'operator', { ...k, action: 'activate' })
    approveLocally(s, p.previewId, p.digest)
    commit(s, 'operator', p.previewId, 'activate')
  }
  insist(capability(s, k).state === 'ACTIVE', 'inactive_recorded_capability')
  return k
}

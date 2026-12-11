import { measureModelDispatches } from './meter.ts'
import { enqueueException } from './outbox.ts'
import { readFileSync } from 'node:fs'
import { type Artifact } from './compiler.ts'
import { checkGraph } from './ir.ts'
import { evaluate, verify, type Evaluation } from './runtime.ts'
import {
  authorized,
  canonical,
  hash,
  id,
  insist,
  now,
  operator,
  repos,
  Stop,
  Store,
  type Actor,
} from './store.ts'
import { contracts } from './tools.ts'
import { unresolved } from './assessment.ts'
export type State = 'DRAFT' | 'VALIDATED' | 'ACTIVE' | 'DISABLED'
export type Key = { capabilityId: string; version: number }
export type Validation = {
  digest: string
  at: string
  ms: number
  passed: boolean
  cases: { name: string; expected: unknown[]; actual: unknown[]; passed: boolean }[]
}
export type Capability = {
  artifact: Artifact
  state: State
  scope: string[]
  revision: number
  validation: Validation | null
}
export function capability(s: Store, k: Key): Capability {
  const row = s.one('SELECT * FROM caps WHERE id=? AND version=?', k.capabilityId, k.version)
  insist(row, 'unknown_capability', 'ESCALATED')
  const { contentHash, ...body } = JSON.parse(row.artifact) as Artifact
  insist(
    contentHash === row.digest &&
      contentHash === hash(body) &&
      body.version === k.version &&
      body.id === k.capabilityId,
    'artifact_hash_mismatch',
    'ESCALATED',
  )
  return {
    artifact: { ...body, contentHash },
    state: row.state,
    scope: JSON.parse(row.scope),
    revision: row.revision,
    validation: row.validation ? JSON.parse(row.validation) : null,
  }
}
export function inspectCapability(s: Store, actor: Actor, k: Key) {
  const c = capability(s, k)
  if (actor !== 'operator') {
    const canRead =
      c.state === 'ACTIVE' &&
      c.scope.some(
        (repo) =>
          c.artifact.resourceScope.includes(repo) &&
          s.one('SELECT enabled FROM grants WHERE actor=? AND repo=?', actor, repo)?.enabled === 1,
      )
    insist(canRead, 'capability_unavailable', 'DENIED')
  }
  return c
}
export function reusable(s: Store, objective: 'triage' | 'classify' = 'triage'): Key {
  const row = s.one(
    "SELECT version,state FROM caps WHERE id=? AND state IN ('ACTIVE','DISABLED') ORDER BY version DESC LIMIT 1",
    'cap_' + objective,
  )
  insist(row?.state === 'ACTIVE', 'no_approved_procedure', 'DENIED')
  // A newer approval or revocation must never silently route to an older, wider version.
  return { capabilityId: 'cap_' + objective, version: row.version }
}
export function currentContracts(a: Artifact) {
  for (const [op, digest] of Object.entries(a.toolContracts))
    insist(contracts[op] === digest, 'tool_contract_changed', 'ESCALATED')
}
export async function validate(s: Store, actor: Actor, k: Key, guard?: () => void) {
  operator(actor)
  guard?.()
  const c = capability(s, k)
  insist(c.state === 'DRAFT', 'candidate_required')
  currentContracts(c.artifact)
  checkGraph(c.artifact.workflow, Object.keys(c.artifact.toolContracts))
  const fixtures = JSON.parse(
    readFileSync(new URL('../fixtures/validation.json', import.meta.url), 'utf8'),
  )
  const testDb = new Store(':memory:')
  const start = performance.now(),
    cases: Validation['cases'] = []
  try {
    for (const f of fixtures) {
      const e = await evaluate(
        testDb,
        f.actor,
        c.artifact.workflow,
        c.artifact.objective,
        f.build,
        f.scope ?? repos,
      )
      const actual = [
          e.result.status,
          e.result.action,
          e.result.classification,
          e.result.incidentId,
        ],
        expected = f[c.artifact.objective]
      cases.push({
        name: f.name,
        expected,
        actual,
        passed: canonical(expected) === canonical(actual),
      })
    }
  } finally {
    testDb.db.close()
  }
  const report = {
    digest: c.artifact.contentHash,
    at: now(),
    ms: performance.now() - start,
    passed: cases.every((x) => x.passed),
    cases,
  }
  s.tx(() => {
    guard?.()
    const fresh = capability(s, k)
    insist(
      fresh.state === 'DRAFT' && fresh.artifact.contentHash === report.digest,
      'stale_candidate',
    )
    s.run(
      'UPDATE caps SET state=?,validation=?,revision=revision+1 WHERE id=? AND version=?',
      report.passed ? 'VALIDATED' : 'DRAFT',
      JSON.stringify(report),
      k.capabilityId,
      k.version,
    )
  })
  return report
}
export function active(s: Store, k: Key, expectedRevision?: number) {
  const c = capability(s, k)
  currentContracts(c.artifact)
  insist(
    c.state === 'ACTIVE' && c.validation?.passed && c.validation.digest === c.artifact.contentHash,
    'capability_inactive',
    'DENIED',
  )
  insist(
    c.scope.every((repo) => c.artifact.resourceScope.includes(repo)),
    'scope_exceeds_artifact',
    'DENIED',
  )
  if (expectedRevision !== undefined)
    insist(c.revision === expectedRevision, 'scope_or_version_changed', 'ESCALATED')
  return c
}
export type Receipt = Evaluation & {
  executionId: string
  capabilityId: string
  version: number
  artifactHash: string | null
  actor: Actor
  buildId: string
  eventId: string | null
  at: string
  exception: null | {
    executionId: string
    version: number
    reason: string
    evidence: { node: string | null; buildVersion: number | null }
    permittedNextSteps: string[]
  }
}
function visible(s: Store, actor: Actor, r: Receipt) {
  insist(actor === 'operator' || r.actor === actor, 'receipt_unavailable', 'DENIED')
  if (r.repo) {
    authorized(s, actor, r.repo)
    if (actor !== 'operator') authorized(s, actor, r.repo, capability(s, r).scope)
  }
}
export function receipt(s: Store, actor: Actor, executionId: string) {
  const row = s.one('SELECT receipt FROM executions WHERE id=?', executionId)
  insist(row, 'receipt_unavailable', 'DENIED')
  const r = JSON.parse(row.receipt) as Receipt
  visible(s, actor, r)
  return r
}
export async function run(
  s: Store,
  actor: Actor,
  k: Key,
  buildId: string,
  eventId: string | null = null,
  signal?: AbortSignal,
  sessionGuard?: () => void,
) {
  const start = performance.now(),
    started = now()
  let digest: string | null = null,
    revision: number | undefined
  const replay = () =>
    eventId
      ? s.one(
          'SELECT build,receipt FROM executions WHERE actor=? AND cap=? AND version=? AND event=?',
          actor,
          k.capabilityId,
          k.version,
          eventId,
        )
      : undefined
  function checkReplay(row: NonNullable<ReturnType<typeof replay>>) {
    insist(row.build === buildId, 'event_parameters_conflict', 'DENIED')
    const c = active(s, k),
      b = s.one('SELECT repo FROM builds WHERE id=?', buildId)
    if (b) authorized(s, actor, b.repo, c.scope)
    const r = JSON.parse(row.receipt) as Receipt
    visible(s, actor, r)
    return r
  }
  sessionGuard?.()
  const cached = replay()
  if (cached) return checkReplay(cached)
  let e: Evaluation = {
    result: unresolved('FAILED'),
    reason: null,
    steps: [],
    toolCalls: 0,
    workerModelCalls: 0,
    repo: null,
    buildVersion: null,
    ms: 0,
  }
  function failed(error: unknown) {
    e.result = unresolved(error instanceof Stop ? error.status : 'FAILED')
    e.reason = error instanceof Stop ? error.message : 'execution_failure'
    if (e.result.status === 'DENIED') {
      e.repo = null
      e.buildVersion = null
      e.steps = []
    }
  }
  try {
    const c = active(s, k)
    digest = c.artifact.contentHash
    revision = c.revision
    const measured = await measureModelDispatches(() =>
      evaluate(s, actor, c.artifact.workflow, c.artifact.objective, buildId, c.scope, {
        signal,
        deadlineMs: c.artifact.limits.deadlineMs,
        guard: () => {
          sessionGuard?.()
          active(s, k, revision)
        },
      }),
    )
    e = measured.value
    e.workerModelCalls = measured.calls
  } catch (error) {
    failed(error)
  }
  return s.tx(() => {
    const prior = replay()
    if (prior) return checkReplay(prior)
    if (e.repo) {
      try {
        sessionGuard?.()
        const current = active(s, k)
        authorized(s, actor, e.repo, current.scope)
        insist(current.revision === revision, 'scope_or_version_changed', 'ESCALATED')
        if (signal?.aborted) throw new Stop('CANCELLED', 'cancelled')
        if (e.result.status === 'SUCCEEDED')
          verify(
            s,
            actor,
            buildId,
            current.scope,
            e.buildVersion,
            current.artifact.objective,
            e.result,
          )
      } catch (error) {
        failed(error)
      }
    }
    if (e.result.status === 'DENIED') {
      e.repo = null
      e.buildVersion = null
      e.steps = []
    }
    if (actor === 'demo')
      insist(
        Number(s.one("SELECT count(*) AS n FROM executions WHERE actor='demo'")?.n) < 5000,
        'demo_execution_capacity',
      )
    const executionId = id('ex')
    const exception = ['ESCALATED', 'UNKNOWN', 'DENIED'].includes(e.result.status)
      ? {
          executionId,
          version: k.version,
          reason: e.reason!,
          evidence: { node: e.steps.at(-1)?.node ?? null, buildVersion: e.buildVersion },
          permittedNextSteps:
            e.result.status === 'DENIED'
              ? ['request_authorized_review']
              : ['inspect_trace', 'investigate_read_only'],
        }
      : null
    const r: Receipt = {
      ...e,
      ...k,
      executionId,
      actor,
      artifactHash: digest,
      buildId,
      eventId,
      at: started,
      ms: performance.now() - start,
      exception,
    }
    s.run(
      'INSERT INTO executions VALUES(?,?,?,?,?,?,?,?)',
      executionId,
      k.capabilityId,
      k.version,
      actor,
      buildId,
      e.repo,
      eventId,
      JSON.stringify(r),
    )
    enqueueException(s, r)
    return r
  })
}

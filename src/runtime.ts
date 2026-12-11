import { setImmediate as yieldTurn } from 'node:timers/promises'
import { type Assessment, unresolved } from './assessment.ts'
import { type Workflow, reference } from './ir.ts'
import { authorized, insist, Stop, type Store, type Actor } from './store.ts'
import { BuildId, normalize, read, type Objective } from './tools.ts'
export type Step = {
  node: string
  op: string
  ms: number
  inputs?: Record<string, unknown>
  outputs?: Record<string, unknown>
  next?: string
}
export type Evaluation = {
  result: Assessment
  reason: string | null
  steps: Step[]
  toolCalls: number
  workerModelCalls: number
  buildVersion: number | null
  repo: string | null
  ms: number
}
type Options = {
  signal?: AbortSignal
  deadlineMs?: number
  guard?: () => void
  afterStep?: (step: Step) => void
}
export function verify(
  s: Store,
  actor: Actor,
  buildId: string,
  scope: readonly string[],
  version: number | null,
  objective: Objective,
  result: Assessment,
) {
  const b = s.one('SELECT * FROM builds WHERE id=?', buildId)
  insist(b, 'build_unavailable', 'ESCALATED')
  authorized(s, actor, b.repo, scope)
  insist(b.version === version, 'stale_resource_version', 'ESCALATED')
  const fingerprint = normalize(b.fingerprint)
  const sig = s.one('SELECT classification FROM signatures WHERE fingerprint=?', fingerprint)
  insist(
    sig && sig.classification === result.classification,
    'classification_postcondition',
    'ESCALATED',
  )
  if (objective === 'classify') {
    insist(
      result.action === 'CLASSIFY' && result.incidentId === null,
      'objective_postcondition',
      'ESCALATED',
    )
    return
  }
  const inc = s.one('SELECT id FROM incidents WHERE repo=? AND fingerprint=?', b.repo, fingerprint)
  insist(
    inc
      ? result.action === 'LINK_INCIDENT' && result.incidentId === inc.id
      : result.action === 'RECOMMEND_OPEN' && result.incidentId === null,
    'incident_postcondition',
    'ESCALATED',
  )
}
export async function evaluate(
  s: Store,
  actor: Actor,
  graph: Workflow,
  objective: Objective,
  buildId: string,
  scope: readonly string[],
  opts: Options = {},
): Promise<Evaluation> {
  const start = performance.now(),
    deadline = start + (opts.deadlineMs ?? 1500)
  const steps: Step[] = [],
    env = new Map<string, Record<string, any>>([['input', { buildId }]])
  let toolCalls = 0,
    version: number | null = null,
    repo: string | null = null,
    answer: Assessment = unresolved('FAILED'),
    reason: string | null = null
  function guard() {
    if (opts.signal?.aborted) throw new Stop('CANCELLED', 'cancelled')
    insist(performance.now() < deadline, 'deadline_exceeded', 'ESCALATED')
    opts.guard?.()
    if (repo) authorized(s, actor, repo, scope)
  }
  const value = (raw: string) => {
    const r = reference(raw),
      record = env.get(r.source)
    insist(record && Object.hasOwn(record, r.field), 'missing_runtime_reference', 'ESCALATED')
    const v = record[r.field]
    return r.normalize ? normalize(v) : v
  }
  try {
    insist(BuildId.safeParse(buildId).success, 'invalid_build_id', 'ESCALATED')
    const row = s.one('SELECT repo FROM builds WHERE id=?', buildId)
    insist(row, 'build_unavailable', 'ESCALATED')
    authorized(s, actor, row.repo, scope)
    repo = row.repo
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    let cursor = graph.entry
    while (true) {
      guard()
      insist(steps.length < graph.maxSteps, 'step_limit', 'ESCALATED')
      const n = nodes.get(cursor)
      insist(n, 'unknown_edge', 'ESCALATED')
      const t = performance.now()
      const step: Step = { node: n.id, op: n.op, ms: 0 }
      steps.push(step)
      if (n.op === 'escalate') throw new Stop('ESCALATED', n.reason)
      if (n.op === 'finish') {
        const proposal: Assessment = {
          status: 'SUCCEEDED',
          action: n.action,
          classification: value(n.classification),
          incidentId: n.incidentId ? value(n.incidentId) : null,
        }
        verify(s, actor, buildId, scope, version, objective, proposal)
        answer = proposal
        step.ms = performance.now() - t
        break
      }
      if (n.op === 'branch') {
        const predicate = value(n.test)
        insist(typeof predicate === 'boolean', 'predicate_type', 'ESCALATED')
        cursor = predicate ? n.yes : n.no
        step.outputs = { matched: predicate }
        step.next = cursor
      } else {
        const args =
          n.op === 'read_build'
            ? { buildId: value(n.buildId) }
            : { repo: value(n.repo), fingerprint: value(n.fingerprint) }
        toolCalls++
        const output = read(s, actor, n.op, args, scope)
        step.inputs = args
        // Keep structured decision evidence. Free-form log text stays in the source adapter.
        step.outputs = Object.fromEntries(
          Object.entries(output).filter(([field]) => field !== 'log'),
        )
        env.set(n.id, output)
        if (n.op === 'read_build') version = output.version
        cursor = n.next
      }
      step.ms = performance.now() - t
      opts.afterStep?.(step)
      await yieldTurn()
    }
  } catch (e) {
    answer = unresolved(e instanceof Stop ? e.status : 'FAILED')
    reason = e instanceof Stop ? e.message : 'interpreter_failure'
  }
  return {
    result: answer,
    reason,
    steps,
    toolCalls,
    workerModelCalls: 0,
    buildVersion: version,
    repo,
    ms: performance.now() - start,
  }
}

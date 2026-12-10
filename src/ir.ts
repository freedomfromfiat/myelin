import { z } from 'zod'
import { Actions } from './assessment.ts'
import { insist } from './store.ts'
import { readOps, type ReadOp } from './tools.ts'

const ref = z.string(),
  edge = z.string(),
  base = { id: z.string() }
const ReadBuild = z.strictObject({ ...base, op: z.literal('read_build'), buildId: ref, next: edge })
const lookupArgs = { repo: ref, fingerprint: ref, next: edge }
const Signature = z.strictObject({
  ...base,
  op: z.literal('lookup_error_signature'),
  ...lookupArgs,
})
const Incident = z.strictObject({ ...base, op: z.literal('find_existing_incident'), ...lookupArgs })
const Branch = z.strictObject({ ...base, op: z.literal('branch'), test: ref, yes: edge, no: edge })
const Finish = z.strictObject({
  ...base,
  op: z.literal('finish'),
  action: Actions,
  classification: ref,
  incidentId: ref.nullable(),
  postcondition: z.enum(['known_signature', 'existing_incident', 'no_incident']),
})
const Escalate = z.strictObject({
  ...base,
  op: z.literal('escalate'),
  reason: z.enum(['unknown_signature', 'unsupported_input', 'missing_evidence']),
})
export const Workflow = z.strictObject({
  name: z.string(),
  input: z.strictObject({ buildId: z.literal('build_id') }),
  entry: edge,
  maxSteps: z.number().int(),
  nodes: z.array(z.union([ReadBuild, Signature, Incident, Branch, Finish, Escalate])),
})
export type Workflow = z.infer<typeof Workflow>
export type Node = Workflow['nodes'][number]
const fields: Record<string, Record<string, string>> = {
  input: { buildId: 'build_id' },
  read_build: { buildId: 'build_id', repo: 'repo', fingerprint: 'fingerprint', version: 'version' },
  lookup_error_signature: {
    known: 'boolean',
    classification: 'classification',
    fingerprint: 'fingerprint',
  },
  find_existing_incident: { exists: 'boolean', incidentId: 'incident_id' },
}
export function reference(raw: string) {
  const match =
    /^(?:(normalize)\(([a-z][a-z0-9_]{0,23})\.([A-Za-z][A-Za-z0-9]*)\)|([a-z][a-z0-9_]{0,23})\.([A-Za-z][A-Za-z0-9]*))$/.exec(
      raw,
    )
  insist(match, 'invalid_reference')
  return { source: match[2] || match[4], field: match[3] || match[5], normalize: !!match[1] }
}
export function nextNodes(n: Node) {
  return n.op === 'branch' ? [n.yes, n.no] : 'next' in n ? [n.next] : []
}
export function checkGraph(raw: unknown, observed: readonly string[]): Workflow {
  const parsed = Workflow.safeParse(raw)
  insist(parsed.success, 'invalid_workflow_schema')
  const g = parsed.data
  insist(g.name.trim().length > 0 && g.name.length <= 80, 'invalid_name')
  insist(
    g.maxSteps >= 1 && g.maxSteps <= 16 && g.nodes.length > 0 && g.nodes.length <= 20,
    'execution_limit',
  )
  const nodes = new Map(g.nodes.map((n) => [n.id, n]))
  insist(
    nodes.size === g.nodes.length &&
      g.nodes.every(
        (n) =>
          /^[a-z][a-z0-9_]{0,23}$/.test(n.id) &&
          !['input', 'constructor', 'prototype'].includes(n.id),
      ),
    'invalid_node_id',
  )
  const visiting = new Set<string>(),
    done = new Set<string>(),
    order: Node[] = []
  function visit(id: string) {
    const n = nodes.get(id)
    insist(n, 'unknown_edge')
    insist(!visiting.has(id), 'cycle')
    if (done.has(id)) return
    visiting.add(id)
    for (const next of nextNodes(n)) visit(next)
    visiting.delete(id)
    done.add(id)
    order.push(n)
  }
  visit(g.entry)
  insist(done.size === g.nodes.length, 'unreachable_node')
  const parents = new Map<string, Set<string>>([[g.entry, new Set(['input'])]]),
    depth = new Map([[g.entry, 1]])
  for (const n of order.reverse()) {
    const defined = parents.get(n.id)!
    const expect = (value: string, type: string) => {
      const r = reference(value)
      insist(defined.has(r.source), 'undefined_reference')
      const sourceOp = r.source === 'input' ? 'input' : nodes.get(r.source)?.op
      insist(
        sourceOp &&
          Object.hasOwn(fields[sourceOp] || {}, r.field) &&
          fields[sourceOp][r.field] === type,
        'incompatible_reference',
      )
      insist(!r.normalize || type === 'fingerprint', 'invalid_transform')
    }
    if (readOps.includes(n.op as ReadOp))
      insist(observed.includes(n.op), 'operation_absent_from_trace')
    if (n.op === 'read_build') expect(n.buildId, 'build_id')
    if (n.op === 'lookup_error_signature' || n.op === 'find_existing_incident') {
      expect(n.repo, 'repo')
      expect(n.fingerprint, 'fingerprint')
    }
    if (n.op === 'branch') expect(n.test, 'boolean')
    if (n.op === 'finish') {
      expect(n.classification, 'classification')
      const conditions = {
        CLASSIFY: 'known_signature',
        LINK_INCIDENT: 'existing_incident',
        RECOMMEND_OPEN: 'no_incident',
      } as const
      insist(n.postcondition === conditions[n.action], 'incompatible_postcondition')
      if (n.action === 'LINK_INCIDENT') {
        insist(n.incidentId, 'missing_incident_reference')
        expect(n.incidentId, 'incident_id')
      } else insist(n.incidentId === null, 'unexpected_incident')
    }
    insist(depth.get(n.id)! <= g.maxSteps, 'path_exceeds_step_limit')
    const out = new Set(defined)
    out.add(n.id)
    for (const next of nextNodes(n)) {
      const prior = parents.get(next)
      parents.set(next, prior ? new Set([...prior].filter((v) => out.has(v))) : new Set(out))
      depth.set(next, Math.max(depth.get(next) || 0, depth.get(n.id)! + 1))
    }
  }
  insist(
    g.nodes.some((n) => n.op === 'escalate') && g.nodes.some((n) => n.op === 'finish'),
    'missing_exit',
  )
  return g
}

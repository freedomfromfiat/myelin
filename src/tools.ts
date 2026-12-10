import { z } from 'zod'
import { authorized, hash, id, insist, now, repos, Stop, type Actor, type Store } from './store.ts'
export const BuildId = z.string().regex(/^B-[0-9]{3,6}$/)
export const Repo = z.enum(repos)
const Fp = z.string().min(1).max(64)
export const Objective = z.enum(['triage', 'classify'])
export type Objective = z.infer<typeof Objective>
export const goals: Record<Objective, string> = {
  triage:
    'Classify a failed build. For a known signature link its existing repository incident or recommend opening one. Escalate unknown signatures.',
  classify:
    'Classify a failed build by its known signature. Escalate unknown signatures. No incident lookup or incident recommendation is needed.',
}
export const readOps = ['read_build', 'lookup_error_signature', 'find_existing_incident'] as const
export type ReadOp = (typeof readOps)[number]
export const registry = {
  read_build: {
    input: z.strictObject({ buildId: BuildId }),
    output: z.strictObject({
      buildId: BuildId,
      repo: Repo,
      fingerprint: Fp,
      log: z.string(),
      version: z.number().int(),
      synthetic: z.literal(true),
    }),
  },
  lookup_error_signature: {
    input: z.strictObject({ repo: Repo, fingerprint: Fp }),
    output: z.strictObject({
      known: z.boolean(),
      classification: z.string().nullable(),
      fingerprint: Fp,
    }),
  },
  find_existing_incident: {
    input: z.strictObject({ repo: Repo, fingerprint: Fp }),
    output: z.strictObject({ exists: z.boolean(), incidentId: z.string().nullable() }),
  },
}
export const toolSchemaVersion = 1
export const contracts = Object.fromEntries(
  readOps.map((op) => [
    op,
    hash({
      version: toolSchemaVersion,
      input: z.toJSONSchema(registry[op].input),
      output: z.toJSONSchema(registry[op].output),
    }),
  ]),
)
export const normalize = (s: string) => s.trim().toUpperCase()
export function read(
  s: Store,
  actor: Actor,
  op: ReadOp,
  args: Record<string, unknown>,
  scope: readonly string[] = repos,
): Record<string, any> {
  insist(Object.hasOwn(registry, op), 'unknown_operation')
  const input = registry[op].input.parse(args)
  if ('buildId' in input) {
    const b = s.one('SELECT * FROM builds WHERE id=?', input.buildId)
    insist(b, 'build_unavailable', 'ESCALATED')
    authorized(s, actor, b.repo, scope)
    return registry.read_build.output.parse({
      buildId: b.id,
      repo: b.repo,
      fingerprint: b.fingerprint,
      log: b.log,
      version: b.version,
      synthetic: true,
    })
  }
  authorized(s, actor, input.repo, scope)
  const fp = normalize(input.fingerprint)
  if (op === 'lookup_error_signature') {
    const k = s.one('SELECT classification FROM signatures WHERE fingerprint=?', fp)
    return registry.lookup_error_signature.output.parse({
      known: !!k,
      classification: k?.classification ?? null,
      fingerprint: fp,
    })
  }
  const i = s.one('SELECT id FROM incidents WHERE repo=? AND fingerprint=?', input.repo, fp)
  return registry.find_existing_incident.output.parse({ exists: !!i, incidentId: i?.id ?? null })
}
export function begin(s: Store, actor: Actor, objective: Objective, buildId: string) {
  BuildId.parse(buildId)
  Objective.parse(objective)
  if (actor === 'demo')
    insist(
      Number(s.one("SELECT count(*) AS n FROM traces WHERE actor='demo'")?.n) < 2500,
      'demo_trace_capacity',
    )
  const traceId = id('tr')
  s.run('INSERT INTO traces VALUES(?,?,?,?,?,NULL)', traceId, actor, objective, buildId, now())
  return { traceId, objective, buildId }
}
export function trace(s: Store, actor: Actor, traceId: string) {
  const t = s.one('SELECT * FROM traces WHERE id=?', traceId)
  insist(t && (actor === t.actor || actor === 'operator'), 'trace_unavailable', 'DENIED')
  const observations = s
    .all('SELECT * FROM observations WHERE trace=? ORDER BY seq', traceId)
    .map((o) => ({
      seq: o.origin_seq ?? o.seq,
      op: o.op,
      contract: o.contract,
      ...(o.schema_version == null ? {} : { schemaVersion: Number(o.schema_version) }),
      args: JSON.parse(o.args),
      result: JSON.parse(o.result),
      dependencies: JSON.parse(o.deps),
      outcome: o.outcome,
      at: o.at,
      durationMs: o.ms,
    }))
  return {
    traceId: t.id,
    actor: t.actor as Actor,
    objective: t.objective as Objective,
    buildId: t.build as string,
    created: t.created,
    closed: t.closed,
    observations,
  }
}
export function traceAccess(s: Store, actor: Actor, t: ReturnType<typeof trace>) {
  const current = s.one('SELECT repo FROM builds WHERE id=?', t.buildId)
  insist(current, 'trace_resource_unavailable', 'DENIED')
  const observedRepos = new Set<string>([current.repo])
  for (const o of t.observations) {
    if (typeof o.args.repo === 'string') observedRepos.add(o.args.repo)
    if (typeof o.result.repo === 'string') observedRepos.add(o.result.repo)
  }
  for (const repo of observedRepos) authorized(s, actor, repo)
}
export function observe(
  s: Store,
  actor: Actor,
  traceId: string,
  op: ReadOp,
  args: Record<string, unknown>,
) {
  return s.tx(() => {
    const t = trace(s, actor, traceId)
    insist(!t.closed && t.actor === actor, 'trace_closed_or_foreign')
    insist(t.observations.length < 12, 'trace_step_limit')
    const parsed = registry[op].input.parse(args)
    const deps: number[] = []
    if ('buildId' in parsed) insist(parsed.buildId === t.buildId, 'trace_build_mismatch')
    else {
      const b = t.observations.find(
        (o) =>
          o.op === 'read_build' &&
          o.outcome === 'SUCCEEDED' &&
          o.result.repo === parsed.repo &&
          normalize(o.result.fingerprint) === normalize(parsed.fingerprint),
      )
      insist(b, 'unobserved_dependency')
      deps.push(b.seq)
    }
    const at = now(),
      start = performance.now()
    let result: Record<string, unknown>,
      outcome = 'SUCCEEDED'
    try {
      result = read(s, actor, op, args)
    } catch (e) {
      if (!(e instanceof Stop)) throw e
      result = { reason: e.message }
      outcome = e.status
    }
    s.run(
      'INSERT INTO observations(trace,op,contract,args,result,deps,outcome,at,ms,schema_version) VALUES(?,?,?,?,?,?,?,?,?,?)',
      traceId,
      op,
      contracts[op],
      JSON.stringify(parsed),
      JSON.stringify(result),
      JSON.stringify(deps),
      outcome,
      at,
      performance.now() - start,
      toolSchemaVersion,
    )
    return { result, outcome }
  })
}
export function complete(s: Store, actor: Actor, traceId: string) {
  return s.tx(() => {
    const t = trace(s, actor, traceId)
    insist(t.actor === actor, 'trace_owner_required', 'DENIED')
    insist(t.observations.length, 'empty_trace')
    if (!t.closed) s.run('UPDATE traces SET closed=? WHERE id=?', now(), traceId)
    return { traceId, steps: t.observations.length, closed: true }
  })
}

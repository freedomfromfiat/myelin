import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { openTrial, startTrial, type OpenTrial } from './trials.ts'
import { panelData } from './panel.ts'
import { compile } from './compiler.ts'
import { observedFinding, outcome } from './experience.ts'
import { recording } from './activity.ts'
import { capability, run, receipt, validate } from './capabilities.ts'
import { preview } from './approval.ts'
import { trace, traceAccess } from './tools.ts'
import { Stop, hash, insist, type Actor, type Store } from './store.ts'

export const GuideArgs = z.strictObject({
  action: z.enum([
    'start',
    'resume',
    'status',
    'teach',
    'approve',
    'again',
    'different',
    'unknown',
    'restrict',
    'restore',
    'scale',
    'cancel',
  ]),
  experimentId: z
    .string()
    .regex(/^exp_[a-f0-9-]{36}$/)
    .optional(),
  requestId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
    .optional(),
})
type Args = z.infer<typeof GuideArgs>
const economics = JSON.parse(
  readFileSync(new URL('../evidence/amortization.json', import.meta.url), 'utf8'),
)
const measuredCompleted = JSON.parse(
  readFileSync(new URL('../evidence/routed-lifecycle.json', import.meta.url), 'utf8'),
).completed
function projections() {
  const n = economics.originalMeasured.tasks
  const fixed = economics.routedMeasured.usd - economics.routedMeasured.fallbackUsd
  return [1, 1000, 1000000].map((requests) => ({
    requests,
    individual: (requests * economics.originalMeasured.solUsd) / n,
    myelin: fixed + (requests * economics.routedMeasured.fallbackUsd) / n,
    fullBatch:
      requests % n === 0 ? (requests * economics.bulkAtObservedMix.estimatedUsd) / n : null,
  }))
}
export function trialView(t: OpenTrial, origin?: string) {
  const { db, row } = t
  let selectedRun = null
  const focus = db.one("SELECT value FROM meta WHERE key='selected_run'")
  if (focus)
    try {
      selectedRun = receipt(db, 'operator', focus.value)
    } catch (e) {
      if (!(e instanceof Stop && e.status === 'DENIED')) throw e
    }
  const view = panelData(db, 'operator', undefined, origin, row.trace)
  const c = view.selected,
    observations = view.source?.observations ?? []
  const passed = c?.validation?.passed === true
  const pending = db
    .all(
      'SELECT id,details,expires FROM approvals WHERE consumed=0 AND expires>? ORDER BY rowid DESC',
      Date.now(),
    )
    .find((r) => c && JSON.parse(r.details).revision === c.revision)
  const phase = row.cancelled
    ? 'cancelled'
    : !view.source?.closed
      ? 'investigate'
      : !c
        ? 'teach'
        : !passed
          ? 'test'
          : c.state !== 'ACTIVE'
            ? 'approve'
            : view.receipts.length
              ? 'challenge'
              : 'reuse'
  const next: Record<string, string> = {
    investigate:
      'A software update failed. Find out why. Read the build, look up its signature, check for an existing incident and finish this investigation using its trace ID.',
    teach:
      'Explain the finding from the recorded reads. Ask “Would you like to teach Myelin to handle the next one?” Wait for the answer before generating software.',
    test: 'Inspect the actual independent checks. A failing program stays in draft. Never request approval for it.',
    approve:
      'The program passed independent tests. Ask the user to review this experiment’s atlas permission. The operator must approve the exact terms in the paired browser.',
    reuse:
      'Offer a different build with the same failure pattern. Use the again action when the user chooses it.',
    challenge:
      'Offer an unfamiliar failure, a permission challenge, or the measured impact. A change of permission requires its own review.',
    cancelled:
      'This experiment ended. Its records remain available. Start a new experiment to try again.',
  }
  return {
    ...view,
    experiment: {
      id: row.id,
      selectedRun,
      phase,
      traceId: row.trace,
      next: next[phase],
      cancelled: !!row.cancelled,
      readCount: observations.length,
      traceWallMs: view.source?.closed
        ? Date.parse(view.source.closed) - Date.parse(view.source.created)
        : null,
      // ChatGPT's model invocation count is unavailable to this server.
      pending: pending
        ? {
            id: pending.id,
            expires: new Date(pending.expires).toISOString(),
            action: JSON.parse(pending.details).action,
          }
        : null,
      scale: db.one("SELECT value FROM meta WHERE key='show_scale'") ? projections() : null,
    },
  }
}
export async function guided(
  root: Store,
  actor: Actor,
  grant: string,
  origin: string | undefined,
  a: Args,
  signal?: AbortSignal,
) {
  insist(
    a.action === 'start' ? !a.experimentId : a.action === 'resume' || !!a.experimentId,
    'experiment_id_required',
  )
  let key = a.action === 'start' ? startTrial(root, actor, grant, a.requestId).id : a.experimentId
  if (a.action === 'resume' && !key) {
    const rows = root.all(
      'SELECT id FROM experiments WHERE owner=? AND cancelled=0 ORDER BY created DESC LIMIT 2',
      hash(['Myelin guided experiment', grant]),
    )
    insist(rows.length === 1, 'choose_original_conversation')
    key = rows[0].id
  }
  insist(key, 'experiment_id_required')
  const t = openTrial(root, actor, grant, key, a.action === 'status'),
    { db, row, guard } = t
  try {
    const k = { capabilityId: 'cap_triage', version: 1 }
    if (a.action === 'cancel') {
      root.run('UPDATE experiments SET cancelled=1 WHERE id=?', key)
      row.cancelled = 1
    } else if (a.action === 'teach') {
      const source = trace(db, actor, row.trace)
      traceAccess(db, actor, source)
      insist(
        source.closed &&
          ['read_build', 'lookup_error_signature', 'find_existing_incident'].every((op) =>
            source.observations.some((o) => o.op === op && o.outcome === 'SUCCEEDED'),
          ),
        'finish_first_round',
      )
      if (!db.one('SELECT id FROM caps WHERE id=? AND version=?', k.capabilityId, 1))
        await recording(db, row.trace, 'compile', () =>
          compile(db, actor, row.trace, undefined, guard),
        )
      const c = capability(db, k)
      if (c.state === 'DRAFT' && !c.validation)
        await recording(db, row.trace, 'test', () => validate(db, actor, k, guard), k.version)
    } else if (['approve', 'restrict', 'restore'].includes(a.action)) {
      const c = capability(db, k)
      const action = a.action === 'approve' ? 'activate' : 'scope'
      let repositories = c.scope
      if (a.action === 'approve') repositories = ['atlas']
      if (a.action === 'restrict') {
        insist(c.state === 'ACTIVE' && c.scope.includes('atlas'), 'scope_challenge_unavailable')
        repositories = c.scope.filter((r) => r !== 'atlas')
      }
      if (a.action === 'restore') {
        const restricted = db.one(
          "SELECT a.details FROM approvals a JOIN change_receipts r ON r.preview=a.id WHERE a.action='scope' AND a.consumed=2 ORDER BY a.rowid DESC LIMIT 1",
        )
        const previous = restricted && JSON.parse(restricted.details)
        insist(
          c.state === 'ACTIVE' &&
            !c.scope.length &&
            previous?.previousScope.includes('atlas') &&
            previous.revision + 1 === c.revision,
          'no_scope_to_restore',
        )
        repositories = previous.previousScope
      }
      if (!(a.action === 'approve' && c.state === 'ACTIVE')) {
        const old = db
          .all(
            'SELECT id,details FROM approvals WHERE consumed=0 AND expires>? AND action=?',
            Date.now(),
            action,
          )
          .find((r) => {
            const d = JSON.parse(r.details)
            return (
              d.revision === c.revision &&
              d.hash === c.artifact.contentHash &&
              JSON.stringify(d.scope) === JSON.stringify(repositories)
            )
          })
        const previewId = old?.id ?? preview(db, actor, { ...k, action, repositories }).previewId
        root.run('INSERT OR IGNORE INTO experiment_reviews VALUES(?,?)', previewId, key)
      }
    } else if (['again', 'different', 'unknown'].includes(a.action)) {
      const c = capability(db, k)
      insist(c.state === 'ACTIVE', 'capability_inactive', 'DENIED')
      const build = a.action === 'unknown' ? 'B-103' : a.action === 'different' ? 'B-104' : 'B-105'
      const event = 'trial-' + a.action + '-' + c.revision + '-' + (a.requestId ?? 'round')
      const existing = db.one(
        'SELECT id FROM executions WHERE actor=? AND cap=? AND version=? AND event=?',
        actor,
        k.capabilityId,
        k.version,
        event,
      )
      const prior = existing ? receipt(db, actor, existing.id) : null
      const result =
        prior?.result.status === 'DENIED'
          ? prior
          : await run(db, actor, k, build, event, signal, guard)
      db.run("INSERT OR REPLACE INTO meta VALUES('selected_run',?)", result.executionId)
    } else if (a.action === 'scale') {
      db.run("INSERT OR REPLACE INTO meta VALUES('show_scale','1')")
    }
    if (a.action !== 'cancel') guard()
    return trialView(t, origin)
  } finally {
    t.close()
  }
}
export const GuideReport = z.object({
  experimentId: z.string(),
  traceId: z.string(),
  buildId: z.string(),
  phase: z.string(),
  task: z.string(),
  nextStep: z.string(),
  observed: z.array(z.object({ tool: z.string(), finding: z.string() })),
  traceWallMs: z.number().nullable(),
  program: z
    .object({
      version: z.number(),
      instructions: z.number(),
      hash: z.string(),
      testsPassed: z.number(),
      testsRun: z.number(),
      state: z.string(),
      where: z.array(z.string()),
      compilerCalls: z.number().nullable(),
    })
    .nullable(),
  lastRun: z
    .object({
      executionId: z.string(),
      buildId: z.string(),
      status: z.string(),
      finding: z.string(),
      reads: z.number(),
      workerMs: z.number(),
      workerModelCalls: z.number(),
    })
    .nullable(),
  comparison: z
    .object({
      basis: z.string(),
      cases: z.number(),
      completed: z.number(),
      individualUsd: z.number(),
      lifecycleUsd: z.number(),
      batchUsd: z.number(),
      limits: z.string(),
    })
    .nullable(),
  pendingApproval: z.boolean(),
  scale: z
    .array(
      z.object({
        requests: z.number(),
        individual: z.number(),
        myelin: z.number(),
        fullBatch: z.number().nullable(),
      }),
    )
    .nullable(),
  sessionTotals: z
    .object({
      runs: z.number(),
      completed: z.number(),
      escalated: z.number(),
      denied: z.number(),
      workerCalls: z.number(),
    })
    .nullable(),
})
export function guideReport(v: ReturnType<typeof trialView>) {
  const c = v.selected,
    r = v.experiment.selectedRun ?? v.receipts[0]
  return {
    experimentId: v.experiment.id,
    traceId: v.experiment.traceId,
    buildId: 'B-101',
    phase: v.experiment.phase,
    task: 'A software update failed. Find out why and whether the team already has an incident for it.',
    nextStep: v.experiment.scale
      ? 'Report actual session outcomes first. Then label the scale table as a projection from the separate 20-build benchmark. Include cheaper full batching, faster handwritten automation, and the one-job case where compilation costs more.'
      : v.experiment.next,
    observed: (v.source?.observations ?? []).map((o) => ({
      tool: o.op,
      finding: observedFinding(o.op, o.result, o.outcome),
    })),
    traceWallMs: v.experiment.traceWallMs,
    program: c
      ? {
          version: c.artifact.version,
          instructions: c.artifact.workflow.nodes.length,
          hash: c.artifact.contentHash,
          testsPassed: c.validation?.cases.filter((x) => x.passed).length ?? 0,
          testsRun: c.validation?.cases.length ?? 0,
          state: c.state,
          where: c.state === 'ACTIVE' ? c.scope : [],
          compilerCalls: v.generation?.calls ?? null,
        }
      : null,
    lastRun: r
      ? {
          executionId: r.executionId,
          buildId: r.buildId,
          status: r.result.status,
          finding: outcome(r).summary,
          reads: r.toolCalls,
          workerMs: r.ms,
          workerModelCalls: r.workerModelCalls,
        }
      : null,
    pendingApproval: !!v.experiment.pending,
    scale: v.experiment.scale,
    sessionTotals: v.totals,
    comparison: v.experiment.scale
      ? {
          basis: economics.basis,
          cases: economics.originalMeasured.tasks,
          completed: measuredCompleted,
          individualUsd: economics.originalMeasured.solUsd,
          lifecycleUsd: economics.routedMeasured.usd,
          batchUsd: economics.bulkAtObservedMix.estimatedUsd,
          limits:
            'The handwritten comparator was faster locally. Cost projections assume one learning cycle and an unchanged mix and price. Worker time excludes ChatGPT.',
        }
      : null,
  }
}

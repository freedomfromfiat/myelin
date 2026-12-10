import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const load = (name: string) =>
  JSON.parse(readFileSync('evidence/' + name + '.json', 'utf8'))
const original = load('benchmark-20'),
  repeat = load('benchmark-20-repeat'),
  routed = load('routed-lifecycle')
const bulk = load('batched-agent').rows.find(
  (r: any) => r.n === 20 && r.model === 'gpt-6.2-sol',
)
const arms = original.arms,
  fixed = routed.fixedUsd
const general = arms.fallback.estimatedUsd / arms.fallback.tasks,
  bounded = routed.fallbackUsd / routed.reviews.length
const classes: Record<string, number> = {}
for (const status of ['SUCCEEDED', 'ESCALATED', 'DENIED']) {
  const tasks = original.rows.filter(
    (r: any) => r.arm === 'agent_sol' && r.result.status === status,
  )
  const runs = new Set(tasks.map((r: any) => r.run))
  const paid = original.usage.filter((u: any) => runs.has(u.run))
  classes[status] =
    paid.reduce((n: number, u: any) => n + u.cost, 0) / tasks.length
}
function curve(
  n: number,
  unknown: number,
  denied: number,
  review: number,
  priceScale = 1,
  recompileAfter = Infinity,
  maintenance = 0,
) {
  const baseline =
    (classes.SUCCEEDED * (1 - unknown - denied) +
      classes.ESCALATED * unknown +
      classes.DENIED * denied) *
    priceScale
  const recurring = review * unknown * priceScale
  const versions = 1 + Math.floor((n - 1) / recompileAfter)
  const startup = fixed * priceScale + maintenance
  const total = startup * versions + recurring * n
  const unitSavings = baseline - recurring
  return {
    n,
    unknown,
    denied,
    priceScale,
    recompileAfter: Number.isFinite(recompileAfter) ? recompileAfter : null,
    maintenanceUsdPerVersion: maintenance,
    versions,
    baselineUsd: baseline * n,
    myelinUsd: total,
    savingsUsd: baseline * n - total,
    firstVersionBreakEven:
      unitSavings > 0 ? Math.ceil(startup / unitSavings) : null,
  }
}
const sizes = [20, 50, 100, 1000, 10000]
const projection = sizes.map((n) => ({
  n,
  conventional: curve(n, 0.15, 0.1, general).baselineUsd,
  originalLifecycle: curve(n, 0.15, 0.1, general).myelinUsd,
  boundedLifecycle: curve(n, 0.15, 0.1, bounded).myelinUsd,
  steadyFullBulkPerTaskRate: (n * bulk.estimatedUsd) / 20,
  proratedBulk: n % 20 !== 0,
}))
const sensitivity = []
for (const unknown of [0, 0.05, 0.15, 0.4, 0.8, 0.9])
  for (const route of ['general', 'bounded'])
    sensitivity.push({
      route,
      ...curve(1000, unknown, 0.1, route === 'general' ? general : bounded),
    })
for (const scale of [1, 0.5, 0.1])
  for (const period of [10, 50, 250, 1000])
    for (const upkeep of [0, 0.01, 0.1])
      sensitivity.push({
        route: 'bounded',
        ...curve(1000, 0.15, 0.1, bounded, scale, period, upkeep),
      })
const fractionThreshold = (review: number) =>
  (0.9 * classes.SUCCEEDED + 0.1 * classes.DENIED) /
  (review + classes.SUCCEEDED - classes.ESCALATED)
const byGraph = ['cap_triage-v1', 'cap_classify-v1', 'chatgpt-live'].map(
  (n) => {
    const v = load(n),
      u = v.compilationUsage[0],
      valid = n === 'chatgpt-live' ? v.validation : load(n + '-validation')
    return {
      source: n,
      objective: v.source.objective,
      nodes: v.artifact.workflow.nodes.length,
      traceId: v.source.traceId,
      hash: v.artifact.contentHash,
      model: u.model,
      compilerMs: u.ms,
      compileUsd: u.cost,
      observedOps: v.source.observations.map((o: any) => o.op),
      executableOps: [
        ...new Set(v.artifact.workflow.nodes.map((w: any) => w.op)),
      ],
      validationPassed: (valid.validation ?? valid).cases.filter(
        (x: any) => x.passed,
      ).length,
    }
  },
)
const known = original.rows.filter(
  (r: any) => r.arm === 'agent_sol' && r.result.status === 'SUCCEEDED',
)
const knownRuns = new Set(known.map((r: any) => r.run)),
  knownUsage = original.usage.filter((r: any) => knownRuns.has(r.run))
const recurrent = {
  knownCompleted: known.length,
  conventionalCalls: knownUsage.length,
  input: knownUsage.reduce((n: number, u: any) => n + u.usage.input_tokens, 0),
  cached: knownUsage.reduce(
    (n: number, u: any) => n + u.usage.input_tokens_details.cached_tokens,
    0,
  ),
  output: knownUsage.reduce(
    (n: number, u: any) => n + u.usage.output_tokens,
    0,
  ),
  usd: knownUsage.reduce((n: number, u: any) => n + u.cost, 0),
  workerCalls: original.rows
    .filter((r: any) => r.arm === 'compiled' && r.result.status === 'SUCCEEDED')
    .reduce((n: number, r: any) => n + r.modelCalls, 0),
}
const report = {
  at: new Date().toISOString(),
  revision: execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  command: 'node scripts/frontier-economics.ts',
  sources: [
    'benchmark-20',
    'benchmark-20-repeat',
    'routed-lifecycle',
    'batched-agent',
    'frontier-resilience',
  ],
  basis:
    'Estimated API charges only. Direct measurements are in the source files. Projection uses measured per-outcome Sol costs and per-exception Astra charges. Recompilation assumes a full repeat of both discovery and compilation. Maintenance dollars are hypothetical external cost per version; measured deterministic validation incurred zero model charges. Uniform price changes preserve a model-only break-even. Ten percent of tasks are denied in sensitivity rows. Bulk pricing assumes full 20-item batches; the 50-item row is a prorated unit rate, not an observed invoice. No hosting, human time or price guarantees.',
  originalMeasured: {
    tasks: 20,
    usd: original.lifecycle.totalEstimatedUsd,
    solUsd: arms.agent_sol.estimatedUsd,
    breakEven: original.lifecycle.breakEvenAtObservedMix,
  },
  repeatMeasured: {
    solUsd: repeat.arms.agent_sol.estimatedUsd,
    workerMedianMs: repeat.arms.compiled.medianMs,
  },
  routedMeasured: {
    usd: routed.lifecycleUsd,
    fallbackUsd: routed.fallbackUsd,
    breakEven: curve(20, 0.15, 0.1, bounded).firstVersionBreakEven,
    ratioCorrectPer1000Tokens:
      routed.completedPer1000Tokens /
      arms.agent_sol.completedPerThousandBilledTokens,
  },
  bulkAtObservedMix: {
    estimatedUsd: bulk.estimatedUsd,
    matched: bulk.matched,
    modelCalls: bulk.modelCalls,
    recurringWorkerPlusReviewsAt20: routed.fallbackUsd,
    breakEvenVsFullSolBatch:
      routed.fallbackUsd >= bulk.estimatedUsd
        ? null
        : Math.ceil(fixed / ((bulk.estimatedUsd - routed.fallbackUsd) / 20)),
  },
  classes,
  meanUsdPerException: { general, bounded },
  knownRecurring: recurrent,
  unfamiliarShareWhereSteadyStateSavingsReachZeroAtTenPercentDenials: {
    general: fractionThreshold(general),
    bounded: fractionThreshold(bounded),
  },
  projection,
  sensitivity,
  byGraph,
}
writeFileSync(
  'evidence/amortization.json',
  JSON.stringify(report, null, 2) + '\n',
)
console.log(
  JSON.stringify({
    routed: report.routedMeasured,
    curves: projection,
    known: recurrent,
    threshold:
      report.unfamiliarShareWhereSteadyStateSavingsReachZeroAtTenPercentDenials,
    graphs: byGraph.map((x) => [x.objective, x.validationPassed]),
  }),
)

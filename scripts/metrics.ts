export function median(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b),
    i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2
}
export function efficiency(report: any, capture: any, compilation: any) {
  for (const [arm, values] of Object.entries(report.arms)) {
    const v = values as any,
      group = report.rows.filter((r: any) => r.arm === arm)
    v.medianMs = median(group.map((r: any) => r.ms))
    v.completedPerThousandBilledTokens =
      v.inputTokens + v.outputTokens
        ? (1000 * v.completed) / (v.inputTokens + v.outputTokens)
        : null
    v.completedPerModelCall = v.modelCalls ? v.completed / v.modelCalls : null
    v.completedPerEstimatedDollar = v.estimatedUsd ? v.completed / v.estimatedUsd : null
  }
  const life = report.lifecycle,
    f = report.arms.fallback,
    b = report.arms.compiled
  const oneTime = [...capture.usage, ...compilation.compilationUsage]
  life.oneTime.inputTokens = oneTime.reduce((v, r) => v + r.usage.input_tokens, 0)
  life.oneTime.outputTokens = oneTime.reduce((v, r) => v + r.usage.output_tokens, 0)
  life.oneTime.cachedInputTokens = oneTime.reduce(
    (v, r) => v + r.usage.input_tokens_details.cached_tokens,
    0,
  )
  life.totalWorkerAndLifecycleModelCalls = oneTime.length + b.modelCalls + (f?.modelCalls || 0)
  life.totalInputTokens = life.oneTime.inputTokens + b.inputTokens + (f?.inputTokens || 0)
  life.totalOutputTokens = life.oneTime.outputTokens + b.outputTokens + (f?.outputTokens || 0)
  life.completedPerThousandBilledTokens =
    (1000 * life.completed) / (life.totalInputTokens + life.totalOutputTokens)
  life.completedPerModelCall = life.completed / life.totalWorkerAndLifecycleModelCalls
  life.completedPerEstimatedDollar = life.completed / life.totalEstimatedUsd
  life.totalMeasuredMs =
    life.oneTime.captureMs +
    life.oneTime.compilationRequestMs +
    life.oneTime.loadValidateAndApproveMs +
    b.totalMs +
    (f?.totalMs || 0)
  life.retryUsd = 0 // Central client disables SDK retries. Each dispatched request has its own ledger row.
  return report
}

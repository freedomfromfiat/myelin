import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { efficiency, median } from './metrics.ts'
import { programmed } from './programmed.ts'
import { connect } from './client.ts'
import { agent } from './agent.ts'
import { prepare } from './replay.ts'
import { models, usageRows } from '../src/ai.ts'
import { Store, id, canonical, insist, now } from '../src/store.ts'
import { type Assessment } from '../src/assessment.ts'
import { capability } from '../src/capabilities.ts'
const fixtures: [string, ...unknown[]][] = JSON.parse(
  readFileSync(new URL('../fixtures/benchmark.json', import.meta.url), 'utf8'),
)
const count = Number(process.argv[2] ?? 20)
insist(Number.isInteger(count) && count >= 1 && count <= 20, 'case_count_1_to_20')
const selection = fixtures.slice(0, count)
const runId = id('bench'),
  db = '.myelin/' + runId + '.sqlite',
  s = new Store(db)
const setupStart = performance.now()
const key = await prepare(s, 'triage')
const setupMs = performance.now() - setupStart
const c = await connect({ reader: true, db })
type Row = {
  buildId: string
  arm: string
  run: string
  expected: unknown[]
  result: Assessment
  correct: boolean
  completed: boolean
  ms: number
  toolCalls: number
  mcpCalls: number
  modelCalls: number
  traceId?: string
  executionId?: string
}
const rows: Row[] = []
function save(path: string, data: unknown) {
  writeFileSync(path + '.tmp', JSON.stringify(data, null, 2) + '\n')
  renameSync(path + '.tmp', path)
}
mkdirSync('evidence', { recursive: true })
function add(
  buildId: string,
  expected: unknown[],
  arm: string,
  run: string,
  result: Assessment,
  extra: Pick<Row, 'ms' | 'toolCalls' | 'mcpCalls' | 'modelCalls' | 'traceId' | 'executionId'>,
) {
  const actual = [result.status, result.action, result.classification, result.incidentId]
  const correct = canonical(actual) === canonical(expected)
  rows.push({
    buildId,
    arm,
    run,
    expected,
    result,
    correct,
    completed: correct && result.status === 'SUCCEEDED',
    ...extra,
  })
  save('.myelin/' + runId + '-partial.json', rows)
}

try {
  const initialIncidents = s.all('SELECT id FROM incidents').length
  for (const [index, [buildId, ...expected]] of selection.entries()) {
    const run = runId + '-' + buildId
    const a = await agent(c, buildId, 'triage', models.baseline, run + '-A')
    add(buildId, expected, 'agent_sol', run + '-A', a.result, {
      ms: a.ms,
      toolCalls: a.toolsUsed,
      mcpCalls: a.toolsUsed + 2,
      modelCalls: a.turns,
      traceId: a.traceId,
    })
    const t = performance.now(),
      b = await c.call('run_capability', { ...key, buildId, eventId: run })
    add(buildId, expected, 'compiled', run + '-B', b.result, {
      ms: performance.now() - t,
      toolCalls: b.toolCalls,
      mcpCalls: 1,
      modelCalls: b.workerModelCalls,
      executionId: b.executionId,
    })
    const p = await programmed(c, buildId)
    add(buildId, expected, 'handwritten', run + '-C', p.result, {
      ms: p.ms,
      toolCalls: p.toolCalls,
      mcpCalls: p.toolCalls + 2,
      modelCalls: 0,
      traceId: p.traceId,
    })
    if (index < 6) {
      const m = await agent(
        c,
        buildId,
        'triage',
        models.compiler,
        run + '-same',
        'same_model_baseline',
      )
      add(buildId, expected, 'agent_astra', run + '-same', m.result, {
        ms: m.ms,
        toolCalls: m.toolsUsed,
        mcpCalls: m.toolsUsed + 2,
        modelCalls: m.turns,
        traceId: m.traceId,
      })
    }
    if (b.result.status === 'ESCALATED') {
      const f = await agent(
        c,
        buildId,
        'triage',
        models.fallback,
        run + '-fallback',
        'exception_reinvestigation',
      )
      add(buildId, expected, 'fallback', run + '-fallback', f.result, {
        ms: f.ms,
        toolCalls: f.toolsUsed,
        mcpCalls: f.toolsUsed + 2,
        modelCalls: f.turns,
        traceId: f.traceId,
      })
    }
    console.log(
      JSON.stringify({
        index: index + 1,
        buildId,
        agent: a.result.status,
        compiled: b.result.status,
        correct: rows.filter((v) => v.buildId === buildId).every((v) => v.correct),
      }),
    )
  }
  const observed = usageRows().filter((r) => String(r.run).startsWith(runId))
  const arms = Object.fromEntries(
    [...new Set(rows.map((r) => r.arm))].map((arm) => {
      const group = rows.filter((r) => r.arm === arm),
        ids = new Set(group.map((r) => r.run)),
        calls = observed.filter((r) => ids.has(String(r.run)))
      const sum = (fn: (r: Row) => number) => group.reduce((a, r) => a + fn(r), 0)
      const usage = (fn: (r: any) => number) => calls.reduce((a, r) => a + fn(r), 0)
      const modelCalls = sum((r) => r.modelCalls)
      insist(modelCalls === calls.length, 'model_dispatch_accounting_mismatch')
      return [
        arm,
        {
          tasks: group.length,
          correctOutcomes: group.filter((r) => r.correct).length,
          completed: group.filter((r) => r.completed).length,
          incorrect: group.filter((r) => !r.correct).length,
          unresolved: group.filter((r) => r.result.status === 'ESCALATED').length,
          denied: group.filter((r) => r.result.status === 'DENIED').length,
          toolCalls: sum((r) => r.toolCalls),
          mcpCalls: sum((r) => r.mcpCalls),
          modelCalls,
          inputTokens: usage((r) => r.usage.input_tokens),
          cachedTokens: usage((r) => r.usage.input_tokens_details.cached_tokens),
          outputTokens: usage((r) => r.usage.output_tokens),
          reasoningTokens: usage((r) => r.usage.output_tokens_details.reasoning_tokens),
          estimatedUsd: usage((r) => r.cost),
          totalMs: sum((r) => r.ms),
          medianMs: median(group.map((r) => r.ms)),
        },
      ]
    }),
  )
  const artifact = capability(s, key),
    saved = JSON.parse(readFileSync('evidence/cap_triage-v1.json', 'utf8'))
  const capture = JSON.parse(readFileSync('evidence/capture.json', 'utf8')).find(
    (x: any) => x.objective === 'triage',
  )
  const compileUsd = saved.compilationUsage.reduce((a: number, x: any) => a + x.cost, 0)
  const captureUsd = capture.usage.reduce((a: number, x: any) => a + x.cost, 0)
  const totalOneTime = compileUsd + captureUsd
  const fallback = arms.fallback,
    compiled = arms.compiled,
    baseline = arms.agent_sol
  const recurringUsd = compiled.estimatedUsd + (fallback?.estimatedUsd || 0)
  const savings = (baseline.estimatedUsd - recurringUsd) / count
  const lifecycle = {
    oneTime: {
      captureUsd,
      compileUsd,
      validationUsd: 0,
      validationMs: artifact.validation?.ms,
      loadValidateAndApproveMs: setupMs,
      captureModelCalls: capture.usage.length,
      compileModelCalls: saved.compilationUsage.length,
      captureMs: capture.ms,
      compilationRequestMs: saved.compilationUsage.reduce((a: number, x: any) => a + x.ms, 0),
    },
    recurringWorkerWithFallbackUsd: recurringUsd,
    totalEstimatedUsd: totalOneTime + recurringUsd,
    completed: compiled.completed + (fallback?.completed || 0),
    fallbackTasks: fallback?.tasks || 0,
    completedFallbackTasks: fallback?.completed || 0,
    unresolved: fallback?.unresolved ?? compiled.unresolved,
    breakEvenAtObservedMix: savings > 0 ? Math.ceil(totalOneTime / savings) : null,
  }
  const out = {
    runId,
    at: now(),
    caseCount: count,
    models,
    artifactHash: artifact.artifact.contentHash,
    fixture: 'fixtures/benchmark.json',
    unit: 'one synthetic triage request',
    msBoundary:
      'Client wall clock per task. MCP tool discovery included for agent. Tool calls count domain reads separately from MCP calls. No model timings are inferred for ChatGPT.',
    arms,
    lifecycle,
    businessSideEffects: {
      incidentsBefore: initialIncidents,
      incidentsAfter: s.all('SELECT id FROM incidents').length,
      createdOperations: s.all('SELECT id FROM operations').length,
    },
    rows,
    usage: observed,
  }
  const suffix = process.argv.includes('--repeat') ? '-repeat' : ''
  save('evidence/benchmark-' + count + suffix + '.json', efficiency(out, capture, saved))
  console.log(JSON.stringify({ arms, lifecycle }, null, 2))
} finally {
  await c.close()
  s.db.close()
}

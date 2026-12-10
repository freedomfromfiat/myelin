import { createReadStream, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { price, usageRows } from '../src/ai.ts'
import { insist, now } from '../src/store.ts'
import type { ResponseUsage } from 'openai/resources/responses/responses'

const path = process.argv[2]
insist(path, 'supply_this_projects_codex_session_log')
let threadId = '',
  model = '',
  peakInput = 0,
  through = ''
let total: Record<string, number> | undefined
for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
  let record
  try {
    record = JSON.parse(line)
  } catch {
    continue
  }
  const p = record.payload
  if (record.type === 'session_meta') threadId = p.id
  if (record.type === 'turn_context' && p.model) {
    insist(!model || model === p.model, 'mixed_models_require_separate_pricing')
    model = p.model
  }
  if (record.type === 'event_msg' && p?.type === 'token_count' && p.info?.total_token_usage) {
    peakInput = Math.max(peakInput, p.info.last_token_usage?.input_tokens ?? 0)
    total = p.info.total_token_usage
    through = record.timestamp
  }
}
insist(total && threadId && model && peakInput <= 272000, 'short_context_counters_required')
const counters = {
  input: total.input_tokens,
  cached: total.cached_input_tokens,
  cacheWrites: total.cache_write_input_tokens,
  output: total.output_tokens,
  reasoningWithinOutput: total.reasoning_output_tokens,
}
function estimate(write30: number) {
  const u: ResponseUsage = {
    input_tokens: counters.input,
    output_tokens: counters.output,
    total_tokens: counters.input + counters.output,
    input_tokens_details: {
      cached_tokens: counters.cached,
      cache_write_tokens: counters.cacheWrites,
      cache_write_tokens_details: {
        ttl_30m_tokens: write30,
        ttl_12h_tokens: counters.cacheWrites - write30,
      },
    },
    output_tokens_details: { reasoning_tokens: counters.reasoningWithinOutput },
  }
  return Number(price(model, u).toFixed(6))
}
const applicationUsd = Number(
  usageRows()
    .reduce((sum, r) => sum + (r.cost ?? r.reserve), 0)
    .toFixed(6),
)
const codexStandardUsd = { allWrites30m: estimate(counters.cacheWrites), allWrites12h: estimate(0) }
const report = {
  asOf: now(),
  lastCodexCounterAt: through,
  threadId,
  model,
  largestObservedRequestInput: peakInput,
  counters,
  codexStandardUsd,
  applicationUsd,
  combinedStandardUsd: {
    allWrites30m: Number((applicationUsd + codexStandardUsd.allWrites30m).toFixed(6)),
    allWrites12h: Number((applicationUsd + codexStandardUsd.allWrites12h).toFixed(6)),
  },
  basis:
    'Observed counters for this development thread and application ledger. Codex service tier and cache-write TTL breakdown are absent from the thread. Both scenarios use public standard-tier short-context rates. Billed reasoning is already included in output. Other threads and actual organization charges are outside this estimate.',
  pricing: 'https://developers.openai.com/api/docs/pricing',
}
writeFileSync('evidence/development-budget.json', JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify({ through, codexStandardUsd, combined: report.combinedStandardUsd }))

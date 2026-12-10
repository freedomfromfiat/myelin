import OpenAI from 'openai'
import { recordModelDispatch } from './meter.ts'
import type {
  Response,
  ResponseCreateParamsNonStreaming,
  ResponseUsage,
} from 'openai/resources/responses/responses'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { id, insist, now } from './store.ts'

export const models = {
  compiler: process.env.MYELIN_COMPILER_MODEL || 'gpt-6.2-astra',
  baseline: process.env.MYELIN_BASELINE_MODEL || 'gpt-6.2-sol',
  fallback: process.env.MYELIN_FALLBACK_MODEL || 'gpt-6.2-astra',
}
const rates: Record<string, number[]> = {
  'gpt-6.2-astra': [8, 40, 0.4, 10, 20],
  'gpt-6.2-sol': [2, 10, 0.1, 2.5, 5],
}
const root = process.env.MYELIN_LEDGER || '.myelin/usage.sqlite'
let ledger: DatabaseSync | undefined
function account() {
  if (!ledger) {
    mkdirSync(dirname(root), { recursive: true, mode: 0o700 })
    ledger = new DatabaseSync(root)
    ledger.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,run TEXT,purpose TEXT,model TEXT,state TEXT,reserve REAL,cost REAL,usage TEXT,response TEXT,started TEXT,ms REAL,expires INTEGER);`)
  }
  return ledger
}
export function usageRows(run?: string): Record<string, any>[] {
  const db = account()
  return (
    run
      ? db.prepare('SELECT * FROM calls WHERE run=? ORDER BY started').all(run)
      : db.prepare('SELECT * FROM calls ORDER BY started').all()
  ).map((r) => ({ ...r, usage: r.usage ? JSON.parse(String(r.usage)) : null }))
}
export function price(model: string, u: ResponseUsage) {
  const [input, output, cached, write30, write12] = rates[model]
  const reads = u.input_tokens_details?.cached_tokens || 0,
    writes = u.input_tokens_details?.cache_write_tokens || 0
  const w30 = u.input_tokens_details?.cache_write_tokens_details?.ttl_30m_tokens || 0
  const w12 =
    u.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens ?? Math.max(0, writes - w30)
  return (
    ((u.input_tokens - reads - writes) * input +
      reads * cached +
      w30 * write30 +
      w12 * write12 +
      u.output_tokens * output) /
    1e6
  )
}
type Request = Pick<
  ResponseCreateParamsNonStreaming,
  | 'input'
  | 'instructions'
  | 'tools'
  | 'text'
  | 'reasoning'
  | 'parallel_tool_calls'
  | 'include'
  | 'max_tool_calls'
>
export async function ask(
  model: string,
  run: string,
  purpose: string,
  request: Request,
  maxOutput: number,
): Promise<Response> {
  insist(Object.hasOwn(rates, model), 'model_price_unconfigured')
  insist(process.env.OPENAI_API_KEY, 'api_key_missing')
  insist(maxOutput >= 32 && maxOutput <= 5000, 'output_limit')
  const bytes = Buffer.byteLength(JSON.stringify(request))
  insist(bytes < 96000, 'input_limit')
  const budget = Number(process.env.MYELIN_SESSION_BUDGET_USD ?? 25)
  insist(Number.isFinite(budget) && budget > 0 && budget <= 25, 'budget_invalid')
  const inputBound = request.tools?.some((t) => t.type === 'mcp') ? 240000 : bytes + 2048
  const reservation =
    (inputBound * Math.max(...[rates[model][0], rates[model][4]]) + maxOutput * rates[model][1]) /
    1e6
  const db = account(),
    call = id('api'),
    start = performance.now()
  db.exec('BEGIN IMMEDIATE')
  try {
    insist(
      !existsSync('.myelin/STOP_BILLING') && process.env.MYELIN_STOP_BILLING !== '1',
      'billing_stopped',
    )
    const total = db
      .prepare('SELECT coalesce(sum(coalesce(cost,reserve)),0) AS value FROM calls')
      .get()!
    const active = db
      .prepare("SELECT count(*) AS n FROM calls WHERE state='reserved' AND expires>?")
      .get(Date.now())!
    insist(Number(active.n) < 4, 'concurrency_limit')
    insist(Number(total.value) + reservation <= budget, 'spending_ceiling')
    db.prepare('INSERT INTO calls VALUES(?,?,?,?,?,?,NULL,NULL,NULL,?,NULL,?)').run(
      call,
      run,
      purpose,
      model,
      'reserved',
      reservation,
      now(),
      Date.now() + 100000,
    )
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  try {
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: 'https://api.openai.com/v1',
      maxRetries: 0,
      timeout: 95000,
    })
    recordModelDispatch()
    const result = await client.responses.create({
      ...request,
      model,
      store: false,
      service_tier: 'default',
      max_output_tokens: maxOutput,
    })
    const u = result.usage
    db.prepare('UPDATE calls SET state=?,cost=?,usage=?,response=?,ms=? WHERE id=?').run(
      u ? 'observed' : 'ambiguous',
      u ? price(model, u) : null,
      u ? JSON.stringify(u) : null,
      result.id,
      performance.now() - start,
      call,
    )
    return result
  } catch (error) {
    const status = error instanceof OpenAI.APIError ? error.status : undefined
    const rejected = status !== undefined && [400, 401, 403, 404, 413, 422, 429].includes(status)
    db.prepare('UPDATE calls SET state=?,cost=?,ms=? WHERE id=?').run(
      rejected ? 'rejected' : 'ambiguous',
      rejected ? 0 : null,
      performance.now() - start,
      call,
    )
    // Retain the reservation after an uncertain outcome. Do not persist request bodies or headers.
    throw new Error(
      'OpenAI request ' +
        (status ?? 'unconfirmed') +
        ' for ' +
        purpose +
        ' (' +
        call +
        ')' +
        (error instanceof OpenAI.APIError && error.code ? ' [' + error.code + ']' : ''),
    )
  }
}

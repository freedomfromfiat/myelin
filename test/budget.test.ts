import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
const dir = mkdtempSync(join(tmpdir(), 'myelin-budget-'))
process.env.MYELIN_LEDGER = join(dir, 'ledger.sqlite')
process.env.OPENAI_API_KEY = 'local-test-placeholder'
const { ask, usageRows, price } = await import('../src/ai.ts')
test('stop switch refuses new model calls before reserving or dispatching', async () => {
  process.env.MYELIN_STOP_BILLING = '1'
  try {
    await assert.rejects(
      () => ask('gpt-6.2-sol', 'stop', 'test', { input: 'x' }, 32),
      /billing_stopped/,
    )
    assert.equal(usageRows().length, 0)
  } finally {
    delete process.env.MYELIN_STOP_BILLING
  }
})
test('reservations survive uncertainty, count against the ceiling, and limit concurrent work', async () => {
  const ledger = new DatabaseSync(process.env.MYELIN_LEDGER!)
  ledger
    .prepare('INSERT INTO calls VALUES(?,?,?,?,?,?,NULL,NULL,NULL,?,NULL,?)')
    .run('old', 'r', 'test', 'gpt-6.2-sol', 'ambiguous', 25, new Date().toISOString(), 0)
  await assert.rejects(
    () => ask('gpt-6.2-sol', 'ceiling', 'test', { input: 'x' }, 32),
    /spending_ceiling/,
  )
  ledger.exec('DELETE FROM calls')
  for (let i = 0; i < 4; i++)
    ledger
      .prepare('INSERT INTO calls VALUES(?,?,?,?,?,?,NULL,NULL,NULL,?,NULL,?)')
      .run(
        'r' + i,
        'r',
        'test',
        'gpt-6.2-sol',
        'reserved',
        0.01,
        new Date().toISOString(),
        Date.now() + 9999,
      )
  await assert.rejects(
    () => ask('gpt-6.2-sol', 'concurrency', 'test', { input: 'x' }, 32),
    /concurrency_limit/,
  )
  ledger.close()
})
test('pricing separates cache reads, cache writes, and billed output with reasoning included once', () => {
  const cost = price('gpt-6.2-astra', {
    input_tokens: 1000,
    output_tokens: 100,
    total_tokens: 1100,
    input_tokens_details: {
      cached_tokens: 200,
      cache_write_tokens: 150,
      cache_write_tokens_details: { ttl_30m_tokens: 100, ttl_12h_tokens: 50 },
    },
    output_tokens_details: { reasoning_tokens: 60 },
  })
  assert.equal(cost, (650 * 8 + 200 * 0.4 + 100 * 10 + 50 * 20 + 100 * 40) / 1e6)
})
test('unknown pricing and oversized inputs fail before billing', async () => {
  await assert.rejects(
    () => ask('unpriced', 'r', 'test', { input: 'x' }, 64),
    /model_price_unconfigured/,
  )
  await assert.rejects(
    () => ask('gpt-6.2-sol', 'r', 'test', { input: 'x'.repeat(97000) }, 64),
    /input_limit/,
  )
})

import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Store, id } from '../src/store.ts'
import { usageRows, models } from '../src/ai.ts'
import { agent } from './agent.ts'
import { connect } from './client.ts'
import { startConsole } from './console.ts'
import { trace } from '../src/tools.ts'
import { capability } from '../src/capabilities.ts'
const dir = join(mkdtempSync(join(tmpdir(), 'myelin-learning-')), 'state.sqlite'),
  out = 'evidence/experience'
mkdirSync(out, { recursive: true })
const s = new Store(dir),
  client = await connect({ db: dir }),
  host = await startConsole(dir, 0)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(90000)
  await page.goto(host.bootstrapUrl)
  const f = page.frameLocator('#panel'),
    runId = id('product_experience')
  await f.getByRole('heading', { name: 'First investigation' }).waitFor()
  const job = agent(client, 'B-101', 'triage', models.baseline, runId, 'experience_discovery')
  const safe = job.then(
    (value) => ({ value, error: null }),
    (error) => ({ value: null, error }),
  )
  let row = s.one('SELECT id FROM traces')
  for (let i = 0; !row && i < 120; i++) {
    await delay(100)
    row = s.one('SELECT id FROM traces')
  }
  assert.ok(row)
  await page.goto(host.origin + '/?traceId=' + row.id)
  const history = await safe
  if (history.error) throw history.error
  assert.equal(history.value?.result.incidentId, 'I-71')
  await f.locator('#compile').waitFor()
  await page.screenshot({ path: out + '/observed.png' })
  await f.locator('#compile').click()
  await f.getByRole('heading', { name: 'Awaiting approval' }).waitFor()
  const k = { capabilityId: 'cap_triage', version: 1 }
  const c = capability(s, k)
  assert.ok(c.validation?.passed)
  await f.locator('#activate').click()
  const review = page.frameLocator('#approval')
  await review.getByRole('button', { name: 'Approve and apply change' }).click()
  await review.getByRole('heading', { name: 'Change recorded' }).waitFor()
  await page.getByRole('button', { name: 'Return to panel' }).click()
  await f.locator('#run').click()
  await f
    .locator('.result')
    .first()
    .getByRole('heading', { name: 'Completed', exact: true })
    .waitFor()
  const live = await client.call('open_myelin', { selection: k })
  const allowed = live.receipts[0]
  assert.equal(allowed.buildId, 'B-104')
  assert.equal(allowed.workerModelCalls, 0)
  const unfamiliar = await client.call('run_capability', { buildId: 'B-103' })
  const denied = await client.call('run_capability', { buildId: 'B-106' })
  assert.equal(unfamiliar.result.status, 'ESCALATED')
  assert.equal(denied.result.status, 'DENIED')
  const calls = [...usageRows(runId), ...usageRows(c.artifact.provenance.usageRun)].map((r) => ({
    purpose: r.purpose,
    model: r.model,
    state: r.state,
    ms: r.ms,
    input: r.usage?.input_tokens,
    output: r.usage?.output_tokens,
    cached: r.usage?.input_tokens_details?.cached_tokens,
    estimatedUsd: r.cost,
  }))
  const proof = {
    at: new Date().toISOString(),
    host: 'Chrome reference host using official MCP Apps bridge. Fresh API agent and compiler. Isolated synthetic database and local operator approval.',
    intent: 'Investigate B-101 and make it repeatable',
    calls,
    estimatedUsd: calls.reduce((s, r) => s + Number(r.estimatedUsd), 0),
    source: trace(s, 'operator', row.id),
    artifact: c.artifact,
    validation: c.validation,
    serviceActivity: live.source.jobs,
    approved: live.approval,
    reuse: allowed,
    unfamiliar,
    denied,
  }
  writeFileSync(out + '/fresh-learning.json', JSON.stringify(proof, null, 2) + '\n')
  console.log({
    calls: calls.length,
    cost: proof.estimatedUsd,
    reads: proof.source.observations.length,
    program: c.artifact.workflow.nodes.length,
    checks: c.validation.cases.length,
    receipts: [allowed, unfamiliar, denied].map((r) => r.result.status),
  })
} finally {
  await browser.close()
  await host.close()
  await client.close()
  s.db.close()
}

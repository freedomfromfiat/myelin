import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { startConsole } from './console.ts'
import { importCandidate, prepare } from './replay.ts'
import { Store } from '../src/store.ts'
import { capability, validate } from '../src/capabilities.ts'
import { begin, observe, complete } from '../src/tools.ts'
const out = 'evidence/experience',
  db = join(mkdtempSync(join(tmpdir(), 'myelin-experience-')), 'isolated.sqlite')
mkdirSync(out, { recursive: true })
const s = new Store(db)
await prepare(s, 'triage')
const k = importCandidate(s, 'triage', 2)
await validate(s, 'operator', k)
const host = await startConsole(db, 0),
  browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 880 },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  })
  const calls: string[] = [],
    errors: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/tool')) calls.push(r.postDataJSON().name)
  })
  page.on('pageerror', (e) => errors.push(e.message))
  const start = performance.now()
  await page.goto(host.bootstrapUrl)
  const f = page.frameLocator('#panel'),
    state = f.locator('#state'),
    review = page.frameLocator('#approval')
  const waitState = (text: string) => f.getByRole('heading', { name: text, exact: true }).waitFor()
  await waitState('Awaiting approval')
  const openMs = performance.now() - start
  const openingCalls = [...calls]
  assert.equal(await f.getByText('Approved for atlas', { exact: true }).count(), 0)
  const visibleTerms: string[] = []
  const words = (await f.locator('main').innerText()).toLowerCase()
  for (const t of [
    'capability',
    'compiled',
    'fixtures',
    'graph',
    'receipts',
    'scope',
    'validation',
  ])
    if (words.includes(t)) visibleTerms.push(t)
  await page.screenshot({ path: out + '/after-desktop.png' })
  await page.setViewportSize({ width: 390, height: 830 })
  await page.screenshot({ path: out + '/after-mobile.png' })
  const layouts = []
  for (const width of [320, 390, 768, 1000]) {
    await page.setViewportSize({ width, height: 880 })
    const overflow = await f.locator('body').evaluate((v) => v.scrollWidth > v.clientWidth + 1)
    assert.equal(overflow, false)
    layouts.push({ width, overflow })
  }
  await f.locator('html').evaluate((el) => (el.style.fontSize = '200%'))
  await page.setViewportSize({ width: 320, height: 830 })
  const wide = await f.locator('body').evaluate((v) =>
    Array.from(v.querySelectorAll('*'))
      .filter(
        (x) =>
          x.getBoundingClientRect().right > v.clientWidth + 1 &&
          x.getBoundingClientRect().width > 0,
      )
      .map((el) => el.tagName + '#' + el.id),
  )
  assert.equal(
    await f.locator('body').evaluate((v) => v.scrollWidth > v.clientWidth + 1),
    false,
    JSON.stringify(wide),
  )
  await f.locator('html').evaluate((el) => (el.style.fontSize = ''))
  await page.setViewportSize({ width: 1000, height: 880 })
  const btn = f.getByRole('button', { name: 'Review and approve' })
  await btn.focus()
  assert.ok(await btn.evaluate((el) => el === document.activeElement))
  await f.getByRole('checkbox', { name: 'atlas' }).uncheck()
  await f.getByRole('checkbox', { name: 'beacon' }).check()
  async function apply() {
    await review.getByRole('button', { name: 'Approve and apply change' }).click()
    await review.getByRole('heading', { name: 'Change recorded' }).waitFor()
    await page.getByRole('button', { name: 'Return to panel' }).click()
    await f.locator('#run').waitFor({ timeout: 10000 })
  }
  await btn.focus()
  await btn.press('Enter')
  await review.getByText('Allow this version to run in beacon.').waitFor()
  assert.equal(capability(s, k).state, 'VALIDATED')
  await page.screenshot({ path: out + '/approval.png' })
  await apply()
  assert.deepEqual(capability(s, k).scope, ['beacon'])
  const receipts = () =>
    s.all('SELECT receipt FROM executions ORDER BY rowid').map((x) => JSON.parse(x.receipt))
  async function run(build: string, label: string) {
    await f.locator('#build').fill(build)
    const n = receipts().length,
      start = performance.now()
    await f.locator('#build').press('Enter')
    try {
      await f
        .locator('.result')
        .first()
        .getByRole('heading', { name: label, exact: true })
        .waitFor({ timeout: 6000 })
    } catch (e) {
      console.error({
        calls,
        errors,
        message: await f
          .locator('main')
          .innerText()
          .then((t) => t.slice(0, 1200)),
        rows: receipts().map((r) => r.result.status),
      })
      throw e
    }
    assert.equal(receipts().length, n + 1)
    return performance.now() - start
  }
  await run('B-104', 'Access denied')
  assert.deepEqual(receipts()[0].steps, [])
  await f.locator('#access > summary').click()
  await f.getByRole('checkbox', { name: 'beacon' }).uncheck()
  await f.getByRole('checkbox', { name: 'atlas' }).check()
  await f.locator('#scope').click()
  await review.getByText('Change permitted repositories to atlas.').waitFor()
  await apply()
  const runMs = await run('B-104', 'Completed')
  await f.locator('.result').first().locator('summary').first().click()
  await f
    .getByText(/Checked the conclusion against build revision/)
    .first()
    .waitFor()
  await page.screenshot({ path: out + '/reused.png' })
  await run('B-103', 'Needs investigation')
  await page.reload()
  await waitState('Ready to use')
  await f.locator('.result').first().getByRole('heading', { name: 'Needs investigation' }).waitFor()
  await f.locator('#first > summary').click()
  await f.getByText('Incident I-71 already covered this failure.').waitFor()
  await f.locator('#program > summary').click()
  await f.locator('.graph-node').first().click()
  assert.ok((await f.locator('#graph-detail').innerText()).includes('read_build'))
  await page.screenshot({ path: out + '/program.png' })
  await f.locator('#tests > summary').click()
  assert.equal(await f.locator('.checks li').count(), 11)
  // Watch a genuinely open trace while new MCP observations arrive. No polling of an unrelated trace.
  const t = begin(s, 'operator', 'triage', 'B-105')
  await page.goto(host.origin + '/?traceId=' + t.traceId)
  await waitState('Learning from this build')
  const o = observe(s, 'operator', t.traceId, 'read_build', { buildId: 'B-105' })
  await f
    .locator('#first')
    .getByText('B-105 in atlas reported TS2322.', { exact: true })
    .waitFor({ timeout: 8000 })
  observe(s, 'operator', t.traceId, 'lookup_error_signature', {
    repo: o.result.repo,
    fingerprint: o.result.fingerprint,
  })
  complete(s, 'operator', t.traceId)
  await waitState('Investigation saved')
  await f
    .locator('#first')
    .getByText('The signature matched type error.', { exact: true })
    .waitFor()
  assert.deepEqual(errors, [])
  const records = receipts()
  assert.deepEqual(
    records.map((r) => r.result.status),
    ['DENIED', 'SUCCEEDED', 'ESCALATED'],
  )
  const summary = {
    at: new Date().toISOString(),
    surface:
      'Chrome, official MCP Apps reference host, isolated database. Original v2 artifact replay; local operator actions.',
    openingCalls,
    openMs,
    runMs,
    workerMs: records[1].ms,
    samples: 1,
    visibleTerms,
    activationActions: ['Review and approve', 'Approve and apply change', 'Return to panel'],
    selectedScope: ['beacon'],
    committedScope: ['beacon'],
    newScope: ['atlas'],
    layouts,
    textSize200At320: true,
    reducedMotion: true,
    keyboardApproval: true,
    liveTraceReadCount: 2,
    reopenRestored: true,
    errors,
    results: records.map((r) => ({
      status: r.result.status,
      build: r.buildId,
      workerCalls: r.workerModelCalls,
      steps: r.steps.length,
      version: r.version,
      workerMs: r.ms,
      executionId: r.executionId,
    })),
  }
  writeFileSync(out + '/after.json', JSON.stringify(summary, null, 2) + '\n')
  console.log(summary)
} finally {
  await browser.close()
  await host.close()
  s.db.close()
}

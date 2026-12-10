import { chromium } from 'playwright-core'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { startConsole } from './console.ts'
import { prepare } from './replay.ts'
import { Store, now } from '../src/store.ts'
const db = join(mkdtempSync(join(tmpdir(), 'myelin-ui-')), 'state.sqlite'),
  s = new Store(db)
await prepare(s, 'triage')
await prepare(s, 'classify')
const host = await startConsole(db, 0)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1000, height: 880 }, colorScheme: 'dark' }),
  errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().replace(/https?:\/\/[^ ]+/g, '[resource]'))
})
try {
  await page.goto(host.bootstrapUrl)
  const p = page.frameLocator('#panel')
  await p.getByRole('heading', { name: 'CI incident triage' }).waitFor({ timeout: 15000 })
  await p.getByRole('button', { name: 'Execute', exact: true }).click()
  await p.getByText('B-104 · succeeded', { exact: true }).waitFor()
  await page.screenshot({ path: 'evidence/panel.png' })
  await p.getByRole('button', { name: 'Graph', exact: true }).click()
  await p.getByText('Generated execution graph', { exact: true }).waitFor()
  await p.getByText('Source trace', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Validation', exact: true }).click()
  await p.getByText('11 / 11', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Overview', exact: true }).click()
  await p.getByRole('checkbox', { name: 'atlas' }).uncheck()
  await p.getByRole('checkbox', { name: 'beacon' }).check()
  await p.getByRole('button', { name: 'Review scope change' }).click()
  await p.getByRole('button', { name: 'Open operator approval' }).click()
  const review = page.frameLocator('#approval')
  await review.getByRole('button', { name: 'Approve and apply change' }).click()
  await review.getByRole('heading', { name: 'Change recorded' }).waitFor()
  await page.getByRole('button', { name: 'Return to panel' }).click()
  await p.getByRole('button', { name: 'Refresh evidence' }).click()
  await p.getByText('Approved for beacon', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Execute', exact: true }).click()
  await p.getByText('B-104 · denied', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Receipts', exact: true }).click()
  assert.ok(await p.getByText('DENIED', { exact: true }).count())
  await page.setViewportSize({ width: 390, height: 830 })
  await p.getByRole('button', { name: 'Overview', exact: true }).click()
  const overflow = await p
    .locator('body')
    .evaluate((body) => body.scrollWidth > body.clientWidth + 1)
  assert.equal(overflow, false)
  assert.deepEqual(errors, [])
  const receipts = s
    .all('SELECT receipt FROM executions ORDER BY rowid')
    .map((x) => JSON.parse(x.receipt))
  assert.equal(receipts[0].result.status, 'SUCCEEDED')
  assert.equal(receipts.at(-1).result.status, 'DENIED')
  const result = {
    at: now(),
    surface: 'Official MCP Apps AppBridge in Chrome, isolated local operator',
    viewports: [1000, 390],
    graph: true,
    validationCases: 11,
    oldScope: ['atlas'],
    newScope: ['beacon'],
    receipts: receipts.map((r) => ({
      id: r.executionId,
      build: r.buildId,
      status: r.result.status,
    })),
    pageErrors: errors,
    overflow,
    chatgptHost: 'unverified',
  }
  writeFileSync('evidence/panel-qa.json', JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result))
} catch (e) {
  console.error(
    JSON.stringify({
      errors,
      host: await page
        .locator('#status')
        .innerText()
        .catch(() => ''),
      frames: await Promise.all(
        page.frames().map((f) =>
          f
            .locator('body')
            .innerText({ timeout: 600 })
            .catch(() => ''),
        ),
      ).then((all) => all.map((text) => text.slice(0, 300))),
    }),
  )
  throw e
} finally {
  await browser.close()
  await host.close()
}

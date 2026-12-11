// Run against release/hackathon-launch-2026-12-10 with the archived panel bundle.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/store.ts'
import { validate, capability } from '../src/capabilities.ts'
import { prepare, importCandidate } from './replay.ts'
import { startConsole } from './console.ts'
const out = 'evidence/experience'
mkdirSync(out, { recursive: true })
const db = join(mkdtempSync(join(tmpdir(), 'myelin-before-')), 'isolated.sqlite')
const s = new Store(db)
await prepare(s, 'triage')
const k = importCandidate(s, 'triage', 2)
await validate(s, 'operator', k)
const host = await startConsole(db, 0)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 880 },
    colorScheme: 'dark',
  })
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/tool')) calls.push(r.postDataJSON().name)
  })
  const start = performance.now()
  await page.goto(host.bootstrapUrl)
  const f = page.frameLocator('#panel')
  await f.getByRole('button', { name: 'Activate', exact: true }).waitFor()
  const openMs = performance.now() - start
  const pendingClaim = await f.getByText('Approved for atlas', { exact: true }).isVisible()
  const text = await f.locator('main').innerText()
  const jargon = ['capability', 'compiled', 'fixtures', 'graph', 'receipts', 'scope', 'validation']
  const visibleTerms = jargon.filter((t) => text.toLowerCase().includes(t))
  const openingCalls = [...calls]
  await page.screenshot({ path: out + '/before-desktop.png' })
  await page.setViewportSize({ width: 390, height: 830 })
  await page.screenshot({ path: out + '/before-mobile.png' })
  await page.setViewportSize({ width: 1000, height: 880 })
  await f.getByRole('checkbox', { name: 'atlas' }).uncheck()
  await f.getByRole('checkbox', { name: 'beacon' }).check()
  await f.getByRole('button', { name: 'Activate', exact: true }).click()
  await f.getByRole('button', { name: 'Open operator approval' }).click()
  const review = page.frameLocator('#approval')
  await review.getByRole('button', { name: 'Approve and apply change' }).click()
  await review.getByRole('heading', { name: 'Change recorded' }).waitFor()
  await page.getByRole('button', { name: 'Return to panel' }).click()
  await f.getByRole('button', { name: 'Refresh evidence' }).click()
  await f.getByRole('button', { name: 'Execute', exact: true }).waitFor()
  const time = performance.now()
  await f.getByRole('button', { name: 'Execute', exact: true }).click()
  await f.getByText('B-104 · succeeded', { exact: true }).waitFor()
  const runMs = performance.now() - time
  const rows = s.all('SELECT receipt FROM executions').map((x) => JSON.parse(x.receipt))
  assert.equal(rows.length, 1)
  const output = {
    release: 'fb386c8db313a2b471153c362e63a9cbaece6b81',
    host: 'Local Chrome MCP Apps reference host; isolated replay of genuine v2; one observational sample',
    openingCalls,
    openMs,
    runMs,
    workerMs: rows[0].ms,
    activationActions: [
      'Activate',
      'Open operator approval',
      'Approve and apply change',
      'Return to panel',
      'Refresh evidence',
    ],
    selectedScope: ['beacon'],
    committedScope: capability(s, k).scope,
    awaitingStateDisplayedApproved: pendingClaim,
    visibleTerms,
    workerResult: rows[0].result.status,
  }
  writeFileSync(out + '/before.json', JSON.stringify(output, null, 2) + '\n')
  console.log(output)
} finally {
  await browser.close()
  await host.close()
  s.db.close()
}

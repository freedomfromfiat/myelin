import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { chromium, type Frame } from 'playwright-core'
import { Store } from '../src/store.ts'
import { prepare, importCandidate } from './replay.ts'
import { validate } from '../src/capabilities.ts'
import { httpApp } from '../src/http.ts'
const root = process.cwd(),
  output = resolve('evidence/experience')
const old = process.env.MYELIN_BASELINE_ROOT,
  axe = process.env.MYELIN_AXE_PATH
if (!old || !axe)
  throw new Error(
    'Set MYELIN_BASELINE_ROOT to the built launch checkout and MYELIN_AXE_PATH to the standalone axe.min.js.',
  )
const baseRev = execFileSync('git', ['-C', old, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (baseRev !== 'fb386c8db313a2b471153c362e63a9cbaece6b81')
  throw new Error('Baseline revision mismatch')
const source = readFileSync(axe, 'utf8'),
  out: Record<string, any> = {}
const browser = await chromium.launch({ channel: 'chrome' })
async function check(frame: Frame) {
  await frame.evaluate(source)
  return frame.evaluate(async () => {
    const engine = (window as any).axe
    const r = await engine.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    })
    return {
      version: engine.version,
      passes: r.passes.length,
      incomplete: r.incomplete.length,
      manualReviewRules: r.incomplete.map((v: any) => v.id),
      violations: r.violations.map((v: any) => ({
        rule: v.id,
        impact: v.impact,
        targets: v.nodes.map((n: any) => n.target),
      })),
    }
  })
}
try {
  for (const [label, checkout] of [
    ['before', old],
    ['after', root],
  ]) {
    process.chdir(checkout)
    const db = join(mkdtempSync(join(tmpdir(), 'myelin-access-')), 'state.sqlite')
    const s = new Store(db)
    await prepare(s, 'triage')
    await validate(s, 'operator', importCandidate(s, 'triage', 2))
    const mod = await import(pathToFileURL(join(checkout, 'scripts/console.ts')).href)
    const host = await mod.startConsole(db, 0)
    const page = await browser.newPage({
      viewport: { width: 1000, height: 880 },
      reducedMotion: 'reduce',
    })
    const samples: number[] = [],
      sizes: number[] = [],
      calls: string[] = []
    page.on('response', async (response) => {
      if (
        response.url().endsWith('/tool') &&
        response.request().postDataJSON().name === 'open_myelin'
      ) {
        const r = await response.json().catch(() => null)
        if (r?.content?.[0]?.text) sizes.push(Buffer.byteLength(r.content[0].text))
      }
    })
    page.on('request', (r) => {
      if (r.url().endsWith('/tool')) calls.push(r.postDataJSON().name)
    })
    try {
      for (let i = 0; i < 8; i++) {
        const started = performance.now()
        if (i === 0) await page.goto(host.bootstrapUrl)
        else await page.reload()
        await page
          .frameLocator('#panel')
          .getByRole('button', {
            name: label === 'before' ? 'Activate' : 'Review and approve',
            exact: true,
          })
          .waitFor()
        samples.push(performance.now() - started)
      }
      const frame = page.frames().find((f) => f.parentFrame() === page.mainFrame())!
      out[label] = {
        coldOpenMs: samples[0],
        warmReopenMs: samples.slice(1),
        primaryTextResponseBytes: sizes,
        openingToolCalls: calls,
        accessibility: await check(frame),
      }
      if (label === 'after') {
        await frame.locator('#first > summary').click()
        await frame.locator('#program > summary').click()
        out.expanded = await check(frame)
      }
    } finally {
      await page.close()
      await host.close()
      s.db.close()
    }
  }
  const s = new Store(':memory:')
  await prepare(s, 'triage')
  const { app } = httpApp(s, '')
  const server = app.listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const a = server.address()
  if (!a || typeof a === 'string') throw new Error('listener')
  const page = await browser.newPage({
    viewport: { width: 390, height: 830 },
    reducedMotion: 'reduce',
  })
  try {
    await page.goto('http://127.0.0.1:' + a.port + '/try')
    await page.getByRole('button', { name: 'Run investigation' }).click()
    try {
      await page.getByRole('heading', { name: 'Completed' }).waitFor({ timeout: 4000 })
    } catch (e) {
      console.error((await page.locator('main').innerText()).slice(0, 450))
      throw e
    }
    await page.screenshot({ path: join(output, 'public-mobile.png') })
    out.publicResult = await check(page.mainFrame())
    await page.goto('http://127.0.0.1:' + a.port + '/showcase')
    out.showcase = await check(page.mainFrame())
  } finally {
    await page.close()
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    s.db.close()
  }
  mkdirSync(output, { recursive: true })
  const report = {
    at: new Date().toISOString(),
    baseline: baseRev,
    surface:
      'Desktop Chrome on one Mac, sequential loopback reference hosts, same v2 artifact; synthetic data. Cold includes browser navigation and bootstrap. Warm includes reload through interactive approval. Automated axe WCAG rules.',
    ...out,
  }
  writeFileSync(join(output, 'audit.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(out).map(([name, x]) => [name, x.accessibility?.violations ?? x.violations]),
      ),
      null,
      2,
    ),
  )
} finally {
  process.chdir(root)
  await browser.close()
}

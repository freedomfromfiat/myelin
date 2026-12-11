import '../src/config.ts'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { connect } from './client.ts'
const base = process.env.MYELIN_PUBLIC_ORIGIN
assert.ok(base && new URL(base).protocol === 'https:', 'Set the canonical HTTPS origin.')
const probes = []
for (const [path, status] of [
  ['/health', 200],
  ['/showcase', 200],
  ['/privacy', 200],
  ['/terms', 200],
  ['/.well-known/oauth-authorization-server', 200],
  ['/operator/mcp', 401],
  ['/try/walkthrough.mp4', 206],
  ['/showcase/demo.mp4', 206],
] as const) {
  const r: Response = await fetch(base + path, {
    headers: path.endsWith('.mp4') ? { Range: 'bytes=0-63' } : {},
    signal: AbortSignal.timeout(12000),
  })
  probes.push({ path, status: r.status, type: r.headers.get('content-type') })
  assert.equal(r.status, status)
  await r.body?.cancel()
}
const c = await connect({ url: base + '/mcp' })
const resource = await c.client.readResource({ uri: 'ui://myelin/investigation-v2' })
assert.ok('text' in resource.contents[0])
const publicNames = (await c.list()).map((t) => t.name)
assert.ok(!publicNames.includes('myelin_experiment') && !publicNames.includes('preview_change'))
await c.close()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 830 } })
  const observed = []
  await page.goto(base + '/try')
  for (const [build, label] of [
    ['B-104', 'Completed'],
    ['B-103', 'Needs investigation'],
    ['B-106', 'Access denied'],
  ]) {
    await page.locator('#build').selectOption(build)
    await page.getByRole('button', { name: 'Run investigation' }).click()
    await page.getByRole('heading', { name: label, exact: true }).waitFor()
    const article = page.locator('main section')
    await article.locator('summary').click()
    const text = await article.innerText()
    const executionId = text.match(/ex_[a-f0-9-]{36}/)?.[0]
    assert.ok(executionId)
    observed.push({ build, label, executionId })
  }
  await page.goto(base + '/try/watch')
  const video = page.locator('video')
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
  })
  await page.waitForFunction(() => document.querySelector('video')!.currentTime > 0.5)
  const playback = await video.evaluate((el: HTMLVideoElement) => ({
    duration: el.duration,
    currentTime: el.currentTime,
    width: el.videoWidth,
    height: el.videoHeight,
    captions: el.textTracks.length,
  }))
  assert.ok(playback.captions > 0)
  mkdirSync('evidence/experience', { recursive: true })
  writeFileSync(
    'evidence/experience/deployment.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        origin: base,
        probes,
        publicCases: observed,
        resource: 'ui://myelin/investigation-v2',
        resourceBytes: Buffer.byteLength(resource.contents[0].text as string),
        publicTools: publicNames,
        playback,
        surface:
          'Public HTTPS in Chrome; anonymous synthetic examples. Private ChatGPT interaction requires its own evidence.',
      },
      null,
      2,
    ) + '\n',
  )
  console.log({ observed, playback })
} finally {
  await browser.close()
}

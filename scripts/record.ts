// Record the actual MCP Apps reference host. Production state and launch movies are untouched.
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Store } from '../src/store.ts'
import { importCandidate } from './replay.ts'
import { startConsole } from './console.ts'
const work = mkdtempSync(join(tmpdir(), 'myelin-product-film-')),
  db = join(work, 'state.sqlite'),
  s = new Store(db)
const k = importCandidate(s, 'triage', 2)
const host = await startConsole(db, 0),
  browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({
  viewport: { width: 1100, height: 860 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
  reducedMotion: 'reduce',
})
const ffmpeg = process.env.MYELIN_FFMPEG || 'ffmpeg',
  ffprobe = process.env.MYELIN_FFPROBE || 'ffprobe'
try {
  await page.goto(host.bootstrapUrl)
  const f = page.frameLocator('#panel')
  await f.getByRole('heading', { name: 'Awaiting tests' }).waitFor()
  const cdp = await page.context().newCDPSession(page)
  const frames: { file: string; t: number }[] = [],
    cues: { start: number; end: number; text: string }[] = []
  const start = performance.now()
  const seconds = () => (performance.now() - start) / 1000
  let filming = true
  function capture(bytes: Buffer, t: number) {
    const file = 'frame-' + String(frames.length).padStart(5, '0') + '.jpg'
    writeFileSync(join(work, file), bytes)
    frames.push({ file, t })
  }
  capture(await page.screenshot({ type: 'jpeg', quality: 90 }), 0)
  cdp.on('Page.screencastFrame', (ev) => {
    if (filming) capture(Buffer.from(ev.data, 'base64'), seconds())
    void cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 })
  async function scene(text: string, action: () => Promise<unknown>, hold = 3500) {
    const begin = seconds()
    await action()
    await delay(hold)
    cues.push({ start: begin, end: seconds(), text })
  }
  await scene(
    'A recorded ChatGPT investigation of synthetic build B-101. This walkthrough uses the local MCP Apps reference host.',
    async () => {
      const first = f.locator('#first > summary')
      await first.click()
      await first.scrollIntoViewIfNeeded()
    },
  )
  await scene(
    'Three observed reads became this eight-instruction program. The build ID is an input.',
    async () => {
      const g = f.locator('#program > summary')
      await g.click()
      await f.locator('.graph-node.read_build').click()
    },
  )
  await scene(
    'Myelin now runs the independent tests again. All eleven expected outcomes match.',
    async () => {
      await f.locator('#validate').click()
      await f.getByRole('heading', { name: 'Awaiting approval' }).waitFor()
      const t = f.locator('#tests > summary')
      await t.click()
      await t.scrollIntoViewIfNeeded()
    },
  )
  await scene(
    'The operator reviews the exact version and repository. Only the operator can grant permission.',
    async () => {
      await f.locator('#activate').click()
      await page
        .frameLocator('#approval')
        .getByRole('button', { name: 'Approve and apply change' })
        .waitFor()
    },
  )
  await scene(
    'With approval for atlas, the worker reads a new build. It recommends opening an incident.',
    async () => {
      const rev = page.frameLocator('#approval')
      await rev.getByRole('button', { name: 'Approve and apply change' }).click()
      await rev.getByRole('heading', { name: 'Change recorded' }).waitFor()
      await page.getByRole('button', { name: 'Return to panel' }).click()
      await f.locator('#run').click()
      await f.locator('.result h3').first().waitFor()
      await f.locator('.result').first().scrollIntoViewIfNeeded()
    },
  )
  await scene(
    'For an unfamiliar signature, the worker hands the case back for investigation.',
    async () => {
      await f.locator('#build').fill('B-103')
      await f.locator('#run').click()
      await f.getByRole('heading', { name: 'Needs investigation', exact: true }).first().waitFor()
      await f.locator('.result').first().scrollIntoViewIfNeeded()
    },
  )
  await scene(
    'A build outside the approved scope stops here. The receipt contains the denial.',
    async () => {
      await f.locator('#build').fill('B-106')
      await f.locator('#run').click()
      await f.getByRole('heading', { name: 'Access denied', exact: true }).first().waitFor()
      await f.locator('.result').first().scrollIntoViewIfNeeded()
    },
    4000,
  )
  filming = false
  await cdp.send('Page.stopScreencast')
  const duration = seconds(),
    clock = (s: number) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23)
  const vtt =
    'WEBVTT\n\n' +
    cues.map((x) => clock(x.start) + ' --> ' + clock(x.end) + '\n' + x.text).join('\n\n') +
    '\n'
  writeFileSync(join(work, 'captions.vtt'), vtt)
  writeFileSync(
    join(work, 'frames.txt'),
    'ffconcat version 1.0\n' +
      frames
        .map(
          (f, i) =>
            "file '" +
            f.file +
            "'\nduration " +
            Math.max(0.001, (frames[i + 1]?.t ?? duration) - f.t),
        )
        .join('\n') +
      "\nfile '" +
      frames.at(-1)!.file +
      "'\n",
  )
  const file = join(work, 'verified.mp4')
  execFileSync(ffmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'concat',
    '-safe',
    '1',
    '-i',
    join(work, 'frames.txt'),
    '-i',
    join(work, 'captions.vtt'),
    '-map',
    '0:v',
    '-map',
    '1:s',
    '-vf',
    'fps=24,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '20',
    '-c:s',
    'mov_text',
    '-metadata:s:s:0',
    'language=eng',
    '-t',
    duration.toFixed(3),
    '-movflags',
    '+faststart',
    file,
  ])
  const media = JSON.parse(
    execFileSync(
      ffprobe,
      [
        '-v',
        'quiet',
        '-show_entries',
        'format=duration,size:stream=codec_name,width,height',
        '-of',
        'json',
        file,
      ],
      { encoding: 'utf8' },
    ),
  )
  assert.ok(
    media.streams.some((v: any) => v.codec_name === 'h264') &&
      media.streams.some((v: any) => v.codec_name === 'mov_text'),
  )
  assert.ok(Math.abs(Number(media.format.duration) - duration) < 0.15)
  const outcomes = s
    .all('SELECT receipt FROM executions ORDER BY rowid')
    .map((v) => JSON.parse(v.receipt).result.status)
  assert.deepEqual(outcomes, ['SUCCEEDED', 'ESCALATED', 'DENIED'])
  mkdirSync('submission', { recursive: true })
  mkdirSync('evidence/experience', { recursive: true })
  copyFileSync(file, resolve('submission/myelin-product-tour.mp4'))
  writeFileSync('submission/myelin-product-tour.vtt', vtt)
  writeFileSync(
    'evidence/experience/product-tour.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        host: 'Local Chrome reference host, genuine archived ChatGPT trace and v2 program, fresh isolated validation and operator approval. Captioned, silent.',
        selection: k,
        capturedFrames: frames.length,
        outcomes,
        media,
        cues,
      },
      null,
      2,
    ) + '\n',
  )
  console.log({ file: 'submission/myelin-product-tour.mp4', media: media.format, outcomes })
} finally {
  await browser.close()
  await host.close()
  s.db.close()
}

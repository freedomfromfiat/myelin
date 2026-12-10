import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Store, now } from '../src/store.ts'
import { importCandidate } from './replay.ts'
import { validate } from '../src/capabilities.ts'
import { startConsole } from './console.ts'
const work = mkdtempSync(join(tmpdir(), 'myelin-record-')),
  db = join(work, 'record.sqlite'),
  s = new Store(db)
const k = importCandidate(s, 'triage', 2)
assert.equal((await validate(s, 'operator', k)).passed, true)
const ffmpeg = process.env.MYELIN_FFMPEG || 'ffmpeg',
  ffprobe = process.env.MYELIN_FFPROBE || 'ffprobe'
const segments = [
  [
    0,
    9,
    'Why should an agent rediscover the same procedure? These are Chat G P T’s recorded M C P calls. It read build one oh one, classified the failure, and found its incident.',
  ],
  [
    9,
    17,
    'Astra compiled that trace into this graph. The build I D is an input. Known signatures branch on current incident state. Unfamiliar signatures escalate.',
  ],
  [
    17,
    26,
    'Eleven independent fixtures checked both repositories, unknown signatures and denied access. The operator reviews this exact version and authorizes Atlas.',
  ],
  [
    26,
    38,
    'A new build now gets a verified recommendation. Across twenty held-out builds, both systems completed fifteen, escalated three and denied two. Sol made fifty-eight model calls. The compiled worker made zero.',
  ],
  [
    38,
    49,
    'Change the approved repository to Beacon. Review and apply the change. The same build now returns denied. Myelin enforces the new scope on the server.',
  ],
  [
    49,
    56,
    'A new Beacon fingerprint escalates. In a separate test, a signed event triggered an Astra investigation.',
  ],
  [56, 60, 'OpenAI is scaling the production of intelligence. Myelin scales its utilization.'],
] as const
const voices = segments.map(([start, end, words], i) => {
  const file = join(work, 'voice-' + i + '.aiff')
  execFileSync('/usr/bin/say', ['-v', 'Samantha', '-r', '178', '-o', file, words])
  const duration = Number(
    execFileSync(
      ffprobe,
      ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
      { encoding: 'utf8' },
    ).trim(),
  )
  assert.ok(duration > 0)
  return { file, rate: Math.max(1, duration / (end - start - 0.18)), seconds: end - start }
})
const host = await startConsole(db, 0),
  browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 820 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
})
const frames: { file: string; t: number }[] = []
try {
  await page.goto(host.bootstrapUrl)
  const p = page.frameLocator('#panel')
  await p.getByRole('heading', { name: 'CI incident triage' }).waitFor()
  await p.getByRole('button', { name: 'Graph', exact: true }).click()
  await p.getByText('Source trace', { exact: true }).waitFor()
  await p.locator('.source summary').first().click()
  const cdp = await page.context().newCDPSession(page)
  let start = performance.now()
  let capturing = true
  const save = (bytes: Buffer, t: number) => {
    const file = join(work, 'frame-' + String(frames.length).padStart(5, '0') + '.jpg')
    writeFileSync(file, bytes)
    frames.push({ file, t })
  }
  save(await page.screenshot({ type: 'jpeg', quality: 90 }), 0)
  start = performance.now()
  cdp.on('Page.screencastFrame', (ev) => {
    if (capturing) save(Buffer.from(ev.data, 'base64'), (performance.now() - start) / 1000)
    void cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 })
  const at = async (seconds: number) => {
    await delay(Math.max(0, start + seconds * 1000 - performance.now()))
  }
  const clickTab = (name: string) => p.getByRole('button', { name, exact: true }).click()
  async function review() {
    await p.getByRole('button', { name: 'Open operator approval' }).click()
    const approval = page.frameLocator('#approval')
    await approval.getByRole('button', { name: 'Approve and apply change' }).click()
    await approval.getByRole('heading', { name: 'Change recorded' }).waitFor()
    await page.getByRole('button', { name: 'Return to panel' }).click()
    await clickTab('Refresh evidence')
  }
  async function execute(build: string, expected: string) {
    await p.getByRole('textbox', { name: 'Build ID' }).fill(build)
    await clickTab('Execute')
    await p.getByText(build + ' · ' + expected, { exact: true }).waitFor()
  }
  await at(4)
  await p.locator('.source summary').first().click()
  await p.locator('.source summary').last().click()
  await at(9)
  await p.locator('.source summary').last().click()
  await p.locator('.graph-node.read_build').click()
  await at(13)
  await p.locator('.graph-node.branch').first().click()
  await at(17)
  await clickTab('Validation')
  await p.getByText('11 / 11', { exact: true }).waitFor()
  await at(20)
  await clickTab('Overview')
  await clickTab('Activate')
  await at(22)
  await review()
  await at(26)
  await execute('B-104', 'succeeded')
  await at(30)
  await clickTab('Receipts')
  await p.getByRole('heading', { name: 'B-104' }).waitFor()
  await at(33)
  await clickTab('Overview')
  await at(38)
  await p.getByRole('checkbox', { name: 'atlas' }).uncheck()
  await p.getByRole('checkbox', { name: 'beacon' }).check()
  await clickTab('Review scope change')
  await at(41)
  await review()
  await p.getByText('Approved for beacon', { exact: true }).waitFor()
  await at(45)
  await execute('B-104', 'denied')
  await at(49)
  await execute('B-108', 'escalated')
  await at(52)
  await clickTab('Receipts')
  await p.getByRole('heading', { name: 'Recorded webhook test' }).waitFor()
  await at(56)
  await page.evaluate(() => {
    document.body.innerHTML =
      '<main style="height:100vh;display:grid;place-content:center;text-align:center;background:#101716;color:#f5f3eb;font:24px system-ui"><b style="font-size:85px;letter-spacing:-.075em">Myelin</b><p style="color:#99e0d5;margin:0">Reason once. Execute at scale.</p><p style="font-size:17px">Make intelligence compound.</p></main>'
  })
  await at(60)
  capturing = false
  await cdp.send('Page.stopScreencast')
  const used = frames.filter((f) => f.t < 60)
  writeFileSync(
    join(work, 'frames.ffconcat'),
    'ffconcat version 1.0\n' +
      used
        .map(
          (f, i) =>
            "file '" + f.file + "'\nduration " + Math.max(0.001, (used[i + 1]?.t ?? 60) - f.t),
        )
        .join('\n') +
      "\nfile '" +
      used.at(-1)!.file +
      "'\n",
  )
  mkdirSync('submission', { recursive: true })
  const audio =
    voices
      .map(
        (v, i) =>
          '[' +
          (i + 1) +
          ':a]atempo=' +
          v.rate.toFixed(5) +
          ',aresample=44100,apad,atrim=duration=' +
          v.seconds +
          '[a' +
          i +
          ']',
      )
      .join(';') +
    ';' +
    voices.map((_, i) => '[a' + i + ']').join('') +
    'concat=n=' +
    voices.length +
    ':v=0:a=1[speech]'
  execFileSync(ffmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    join(work, 'frames.ffconcat'),
    ...voices.flatMap((v) => ['-i', v.file]),
    '-filter_complex',
    audio,
    '-map',
    '0:v:0',
    '-map',
    '[speech]',
    '-vf',
    'fps=24,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '19',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-t',
    '60',
    '-movflags',
    '+faststart',
    resolve('submission/myelin-demo.mp4'),
  ])
  const media = JSON.parse(
    execFileSync(
      ffprobe,
      [
        '-v',
        'quiet',
        '-show_entries',
        'format=duration,size:stream=codec_name,width,height,duration',
        '-of',
        'json',
        'submission/myelin-demo.mp4',
      ],
      { encoding: 'utf8' },
    ),
  )
  assert.ok(Math.abs(Number(media.format.duration) - 60) < 0.12)
  assert.equal(media.streams.length, 2)
  const stamp = (n: number) =>
    '00:' +
    String(Math.floor(n / 60)).padStart(2, '0') +
    ':' +
    String(n % 60).padStart(2, '0') +
    '.000'
  writeFileSync(
    'submission/myelin-demo.vtt',
    'WEBVTT\n\n' +
      segments
        .map(([a, b, t], i) => i + 1 + '\n' + stamp(a) + ' --> ' + stamp(b) + '\n' + t)
        .join('\n\n') +
      '\n',
  )
  const outcomes = s.all('SELECT receipt FROM executions ORDER BY rowid').map((x) => {
    const r = JSON.parse(x.receipt)
    return { executionId: r.executionId, buildId: r.buildId, status: r.result.status }
  })
  const report = {
    recordedAt: now(),
    host: 'Myelin local host using the official MCP Apps AppBridge in Chrome',
    source:
      'Actual previously captured authenticated ChatGPT MCP trace and its Astra-compiled v2 artifact. Validation and UI actions ran in a fresh synthetic database.',
    narration: 'macOS Samantha synthesized voice',
    chatgptHost:
      'Verified separately through OAuth, actual trace calls, the native resource, app-only refresh and a panel execution receipt.',
    dotHandling: 'unverified',
    capturedFrames: used.length,
    media,
    outcomes,
  }
  writeFileSync('evidence/recording.json', JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
} finally {
  await browser.close()
  await host.close()
  s.db.close()
}

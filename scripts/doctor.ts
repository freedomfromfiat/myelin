import '../src/config.ts'
import { connect } from './client.ts'
const remote = process.argv.includes('--public')
const base = remote
  ? process.env.MYELIN_PUBLIC_ORIGIN
  : 'http://127.0.0.1:' + Number(process.env.MYELIN_PORT || 4317)
if (!base)
  throw new Error('Set MYELIN_PUBLIC_ORIGIN to the canonical HTTPS origin for the public check.')
const report: { check: string; ok: boolean; detail: string }[] = []
for (const [path, status] of [
  ['/health', 200],
  ['/try', 200],
  ['/showcase', 200],
  ...(process.env.MYELIN_PUBLIC_ORIGIN
    ? [
        ['/.well-known/oauth-authorization-server', 200],
        ['/operator/mcp', 401],
      ]
    : []),
] as [string, number][]) {
  try {
    const r = await fetch(base + path, { signal: AbortSignal.timeout(8000), redirect: 'manual' })
    const detail =
      path === '/health' && r.ok
        ? 'Service ' + String((await r.json()).serviceVersion ?? 'launch')
        : 'HTTP ' + r.status
    report.push({ check: path, ok: r.status === status, detail })
    await r.body?.cancel().catch(() => {})
  } catch {
    report.push({
      check: path,
      ok: false,
      detail: 'Unreachable. Check the server, canonical origin and tunnel.',
    })
  }
}
try {
  const c = await connect({ url: base + '/mcp' })
  try {
    const tool = (await c.list()).find((t) => t.name === 'open_myelin')
    const uri = (tool?._meta?.ui as { resourceUri?: string })?.resourceUri
    if (!uri) throw new Error('panel_missing')
    const result = await c.client.readResource({ uri })
    report.push({
      check: 'MCP conversation resource',
      ok: result.contents.some((c) => 'text' in c && c.text.includes('Myelin')),
      detail: uri,
    })
  } finally {
    await c.close()
  }
} catch {
  report.push({
    check: 'MCP conversation resource',
    ok: false,
    detail: 'Check npm run panel:build and the /mcp route.',
  })
}
console.log(JSON.stringify({ origin: base, checks: report }, null, 2))
if (report.some((r) => !r.ok)) process.exitCode = 1

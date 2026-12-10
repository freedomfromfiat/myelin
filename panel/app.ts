import { drawGraph } from './graph.ts'
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'
import { OpenAIExtensions } from '@openai/mcp-extensions/app'
import type { z } from 'zod'
import type { PanelData } from '../src/panel.ts'
import type { Receipt } from '../src/capabilities.ts'
type Data = z.infer<typeof PanelData>
const app = new App({ name: 'Myelin · Capability review', version: '0.1.0' })
new OpenAIExtensions(app)
const root = document.getElementById('app')!
let data: Data | null = null,
  tab = 'Overview',
  busy = false,
  message = '',
  error = false,
  buildId = 'B-104',
  last: Receipt | null = null
let pending: { previewId: string; digest: string; details: Record<string, unknown> } | null = null
const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (t) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t]!,
  )
const pretty = (x: unknown) => esc(JSON.stringify(x, null, 2))
const label = (s: string) => s.toLowerCase().replaceAll('_', ' ')
const status = (s: string) =>
  '<span class="status ' +
  (['ACTIVE', 'SUCCEEDED', 'VALIDATED'].includes(s)
    ? 'ok'
    : ['DENIED', 'FAILED', 'DISABLED'].includes(s)
      ? 'bad'
      : 'warn') +
  '">' +
  esc(s) +
  '</span>'
const ms = (x: number) => (x >= 1000 ? (x / 1000).toFixed(2) + ' s' : x.toFixed(1) + ' ms')
const capName = (id: string) =>
  id === 'cap_triage' ? 'CI incident triage' : 'Failure classification'
const key = () => ({
  capabilityId: data!.selected!.artifact.id,
  version: data!.selected!.artifact.version,
})
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await app.callServerTool({ name, arguments: args })
  if (r.isError) throw new Error((r.content?.[0] as { text?: string })?.text || 'Tool failed')
  return r.structuredContent as Record<string, any>
}
function receiptView(r: Receipt) {
  return (
    '<article class="card receipt"><div class="row spread"><h2>' +
    esc(r.buildId) +
    '</h2>' +
    status(r.result.status) +
    '</div><p>' +
    esc(r.result.action ? label(r.result.action) : label(r.reason || r.result.status)) +
    (r.result.incidentId ? ' · ' + esc(r.result.incidentId) : '') +
    '</p><p class="sub">' +
    esc(r.result.classification || '') +
    ' · ' +
    r.workerModelCalls +
    ' worker model calls · ' +
    ms(r.ms) +
    '</p><details><summary>Execution receipt</summary><pre>' +
    pretty(r) +
    '</pre></details></article>'
  )
}
let clearGraph: (() => void) | null = null
function graph() {
  const a = data!.selected!.artifact
  return (
    '<section class="card"><div class="row spread"><h2>Generated execution graph</h2><span class="pill">' +
    a.workflow.nodes.length +
    ' nodes</span></div><p class="sub"><code>' +
    esc(a.workflow.name) +
    '</code> · input <code>buildId</code> · limit ' +
    a.limits.steps +
    ' steps</p><div class="dag" id="graph-view" aria-label="Generated decision graph"></div><pre id="graph-detail" hidden></pre><details><summary>Immutable artifact</summary><pre>' +
    pretty(a) +
    '</pre></details></section>'
  )
}
function provenance() {
  const source = data!.source
  if (!source)
    return '<section class="card"><h2>Source trace</h2><p>Source observations require access to the originating trace and repository.</p></section>'
  return (
    '<section class="card source"><h2>Source trace</h2><p class="sub">' +
    esc(source.acquisition) +
    '</p><p class="sub mono receipt-id">' +
    esc(source.traceId) +
    '</p><p>' +
    esc(source.buildId) +
    ' · ' +
    source.observations.length +
    ' observed reads</p>' +
    source.observations
      .map(
        (o) =>
          '<details class="case"><summary><code>' +
          esc(o.op) +
          '</code></summary><pre>' +
          pretty(o) +
          '</pre></details>',
      )
      .join('') +
    '</section>'
  )
}
function checks() {
  const v = data!.selected!.validation
  if (!v)
    return '<section class="card"><h2>Independent validation</h2><p>This candidate is awaiting validation.</p></section>'
  return (
    '<section class="card"><div class="row spread"><h2>Independent validation</h2><b>' +
    v.cases.filter((x) => x.passed).length +
    ' / ' +
    v.cases.length +
    '</b></div><p class="sub">Fixture outcomes · ' +
    ms(v.ms) +
    '</p>' +
    v.cases
      .map(
        (t) =>
          '<details class="case"><summary><span class="' +
          (t.passed ? 'ok' : 'bad') +
          '">' +
          (t.passed ? '✓' : '×') +
          '</span> ' +
          esc(t.name) +
          '</summary><pre>' +
          pretty({ expected: t.expected, actual: t.actual }) +
          '</pre></details>',
      )
      .join('') +
    '</section>'
  )
}
function benchmark() {
  const b = data!.benchmark
  if (!b)
    return '<section class="card"><h2>Measured performance</h2><p>No benchmark has been recorded for this exact artifact.</p></section>'
  const arms = b.arms as Record<
    string,
    {
      modelCalls: number
      completed: number
      unresolved: number
      denied: number
      correctOutcomes: number
      medianMs: number
      estimatedUsd: number
    }
  >
  const a = arms.agent_sol,
    c = arms.compiled
  return (
    '<section class="card"><div class="row spread"><h2>Measured execution</h2><span class="eyebrow">' +
    b.caseCount +
    ' held-out builds</span></div><div class="metrics"><div><span class="sub">Agent model calls</span><b class="kpi">' +
    a.modelCalls +
    '</b></div><div><span class="sub">Compiled worker calls</span><b class="kpi teal">' +
    c.modelCalls +
    '</b></div></div><div class="pair"><span>Agent median</span><b class="mono">' +
    ms(a.medianMs) +
    '</b></div><div class="pair"><span>Compiled median</span><b class="mono teal">' +
    ms(c.medianMs) +
    '</b></div><div class="bar" aria-hidden="true"><i style="flex:' +
    c.completed +
    '"></i><i style="flex:' +
    c.unresolved +
    '"></i><i style="flex:' +
    c.denied +
    '"></i></div><p class="sub">' +
    c.completed +
    ' completed · ' +
    c.unresolved +
    ' escalated · ' +
    c.denied +
    ' denied</p><details><summary>Costs and baselines</summary><pre>' +
    pretty({
      agentUsd: a.estimatedUsd,
      handwritten: arms.handwritten,
      sameModel: arms.agent_astra,
      lifecycle: b.lifecycle,
    }) +
    '</pre></details></section>'
  )
}
function scopeCard() {
  const c = data!.selected!
  return (
    '<section class="card"><div class="row spread"><h2>Repository scope</h2><span class="pill">rev ' +
    c.revision +
    '</span></div><p class="sub">Approved for ' +
    esc(c.scope.length ? c.scope.join(', ') : 'no repositories') +
    '</p>' +
    (data!.operator
      ? '<div class="scope-options">' +
        data!.repositories
          .map(
            (r) =>
              '<label><input type="checkbox" name="repo" value="' +
              esc(r) +
              '" ' +
              (c.scope.includes(r) ? 'checked' : '') +
              '>' +
              esc(r) +
              '</label>',
          )
          .join('') +
        '</div><div class="row buttons">' +
        (c.state === 'ACTIVE'
          ? '<button data-change="scope">Review scope change</button><button class="danger" data-change="disable">Disable</button>'
          : c.state === 'VALIDATED'
            ? '<button data-change="activate">Activate</button>'
            : '') +
        '</div>'
      : '') +
    '</section>'
  )
}
function deliveryProof() {
  const p = data?.eventProof
  if (!p) return ''
  return (
    '<section class="card"><div class="row spread"><h2>Recorded webhook test</h2><span class="pill">exception.detected</span></div><div class="row"><code>' +
    p.statuses.map((s) => 'HTTP ' + s).join(' → ') +
    '</code><span class="ok">' +
    (p.verified ? 'Signatures verified' : 'Verification incomplete') +
    '</span></div><p class="sub mono receipt-id">' +
    esc(p.eventId) +
    '</p><p class="sub">Independent HTTPS receiver · Dot investigation unverified</p></section>'
  )
}
function render() {
  clearGraph?.()
  clearGraph = null
  if (!data) return
  const c = data.selected
  const header =
    '<div class="mast"><div class="brand"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>Myelin</div><span class="eyebrow">Synthetic CI</span></div>'
  if (!c) {
    root.innerHTML =
      '<main>' +
      header +
      '<h1>Capability review</h1><p>Compile a completed trace to review its first capability.</p><button id="refresh">Refresh</button></main>'
    attach()
    return
  }
  const a = c.artifact,
    notes = message
      ? '<p role="status" class="notice ' + (error ? 'error' : '') + '">' + esc(message) + '</p>'
      : ''
  const preview = pending
    ? '<section class="card"><h2>Review requested change</h2><pre>' +
      pretty(pending.details) +
      '</pre><div class="row">' +
      (data.reviewOrigin
        ? '<button id="review" class="primary">Open operator approval</button>'
        : '<p class="sub">Approve in the local terminal with <code>npm run operator -- approve ' +
          esc(pending.previewId) +
          '</code>.</p>') +
      '<button id="cancel">Dismiss</button></div></section>'
    : ''
  const choose =
    '<label class="sr" for="choose">Capability version</label><select id="choose">' +
    data.catalog
      .map(
        (k) =>
          '<option ' +
          (k.capabilityId === a.id && k.version === a.version ? 'selected' : '') +
          ' value="' +
          esc(k.capabilityId) +
          '|' +
          k.version +
          '">' +
          esc(capName(k.capabilityId)) +
          ' · v' +
          k.version +
          '</option>',
      )
      .join('') +
    '</select>'
  const runBox =
    '<section class="card"><h2>Run investigation</h2><p class="sub">Read current build and incident state.</p><div class="form"><label class="sr" for="build">Build ID</label><input id="build" type="text" required pattern="B-[0-9]{3,6}" value="' +
    esc(buildId) +
    '"><button id="run" type="button" class="primary" ' +
    (c.state === 'ACTIVE' ? '' : 'disabled') +
    '>Execute</button></div></section>'
  let contents = ''
  if (tab === 'Overview')
    contents =
      '<div class="grid"><div>' +
      benchmark() +
      runBox +
      '</div><div>' +
      scopeCard() +
      '<section class="card"><h2>Compilation evidence</h2><div class="pair"><span>Observed tool calls</span><b>' +
      a.provenance.observationIds.length +
      '</b></div><div class="pair"><span>Generated graph</span><b>' +
      a.workflow.nodes.length +
      ' nodes</b></div><div class="pair"><span>Validation fixtures</span><b>' +
      (c.validation
        ? c.validation.cases.filter((x) => x.passed).length + ' / ' + c.validation.cases.length
        : 'Awaiting test') +
      '</b></div><p class="sub mono">' +
      esc(a.provenance.model) +
      '</p></section></div></div>' +
      (last ? receiptView(last) : '')
  if (tab === 'Graph') contents = '<div class="graph-layout">' + graph() + provenance() + '</div>'
  if (tab === 'Validation') contents = checks()
  if (tab === 'Receipts')
    contents =
      deliveryProof() +
      (data.receipts.length
        ? data.receipts.map((r) => receiptView(r as Receipt)).join('')
        : '<section class="card">No visible executions for this version.</section>')
  root.innerHTML =
    '<main>' +
    header +
    '<div class="head"><div class="row spread"><span class="eyebrow">Capability review</span>' +
    choose +
    '</div><h1>' +
    esc(capName(a.id)) +
    '</h1><div class="row">' +
    status(c.state) +
    '<code class="sub">v' +
    a.version +
    ' · ' +
    esc(a.contentHash.slice(0, 12)) +
    '</code></div></div><nav class="tabs" aria-label="Capability views">' +
    ['Overview', 'Graph', 'Validation', 'Receipts']
      .map(
        (t) => '<button data-tab="' + t + '" aria-current="' + (t === tab) + '">' + t + '</button>',
      )
      .join('') +
    '</nav>' +
    notes +
    preview +
    contents +
    '<div class="foot"><span>Reason once. Execute at scale.</span><button id="refresh">Refresh evidence</button></div></main>'
  attach()
  const graphView = document.getElementById('graph-view')
  if (graphView) clearGraph = drawGraph(graphView, a.workflow)
  if (busy)
    root.querySelectorAll<HTMLButtonElement>('button,select').forEach((el) => (el.disabled = true))
}
async function refresh(selection = data?.selected ? key() : undefined) {
  data = (await call('inspect_workspace', selection ? { selection } : {})) as Data
}
async function perform(fn: () => Promise<void>) {
  if (busy) return
  busy = true
  message = 'Working…'
  error = false
  render()
  try {
    await fn()
  } catch (e) {
    error = true
    message = e instanceof Error ? e.message : 'Request failed'
  } finally {
    busy = false
    render()
  }
}
function attach() {
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.tab!
        render()
      }),
  )
  const sel = root.querySelector<HTMLSelectElement>('#choose')
  if (sel)
    sel.onchange = () => {
      const [capabilityId, v] = sel.value.split('|')
      void perform(async () => {
        await refresh({ capabilityId, version: Number(v) })
        last = null
        pending = null
        message = ''
      })
    }
  const input = root.querySelector<HTMLInputElement>('#build')
  if (input)
    input.oninput = () => {
      buildId = input.value
    }
  const runButton = root.querySelector<HTMLButtonElement>('#run')
  if (input)
    input.onkeydown = (e) => {
      if (e.key === 'Enter') runButton?.click()
    }
  if (runButton)
    runButton.onclick = () => {
      if (input && !input.reportValidity()) return
      void perform(async () => {
        last = (await call('run_capability', {
          ...key(),
          buildId,
          eventId: 'panel-' + crypto.randomUUID(),
        })) as Receipt
        await refresh()
        message = buildId + ' · ' + label(last.result.status)
      })
    }
  root.querySelectorAll<HTMLButtonElement>('[data-change]').forEach(
    (b) =>
      (b.onclick = () => {
        const action = b.dataset.change,
          repositories = Array.from(
            root.querySelectorAll<HTMLInputElement>('input[name=repo]:checked'),
            (i) => i.value,
          )
        void perform(async () => {
          pending = (await call('preview_change', {
            ...key(),
            action,
            ...(action === 'scope' ? { repositories } : {}),
          })) as typeof pending
          message = 'Preview ready for operator review.'
        })
      }),
  )
  const review = root.querySelector<HTMLButtonElement>('#review')
  if (review)
    review.onclick = () =>
      void perform(async () => {
        await app.openLink({ url: data!.reviewOrigin + '/review/' + pending!.previewId })
        message = 'Refresh evidence after the operator approves the change.'
      })
  const cancel = root.querySelector<HTMLButtonElement>('#cancel')
  if (cancel)
    cancel.onclick = () => {
      pending = null
      message = ''
      render()
    }
  const reload = root.querySelector<HTMLButtonElement>('#refresh')
  if (reload)
    reload.onclick = () =>
      void perform(async () => {
        await refresh()
        pending = null
        message = 'Evidence refreshed.'
      })
}
function theme(ctx: ReturnType<App['getHostContext']>) {
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme)
    document.documentElement.dataset.theme = ctx.theme
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
}
app.addEventListener('hostcontextchanged', theme)
app.ontoolresult = (result) => {
  if (result.structuredContent && 'catalog' in result.structuredContent) {
    data = result.structuredContent as Data
    render()
  }
}
try {
  await app.connect()
  theme(app.getHostContext())
  if (!data) {
    await refresh()
    render()
  }
} catch {
  root.innerHTML =
    '<p class="loading" role="alert">The review panel could not connect. Reopen Myelin and refresh the plugin connection.</p>'
}

import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'
import { OpenAIExtensions } from '@openai/mcp-extensions/app'
import type { Receipt } from '../src/capabilities.ts'
import { procedureName, readiness, outcome, recovery } from '../src/experience.ts'
import {
  h,
  fold,
  stamp,
  moments,
  firstEncounter,
  program,
  tests,
  raw as rawRecord,
  resultCard,
  useOverTime,
  type Data,
} from './story.ts'
import { trialControls, trialImpact, trialTitles } from './experiment.ts'
import { drawGraph } from './graph.ts'
const app = new App({ name: 'Myelin', version: '0.2.0' })
new OpenAIExtensions(app)
const root = document.querySelector<HTMLElement>('#app')!
type Selection = { capabilityId: string; version: number }
type Location = { selection?: Selection; traceId?: string }
let data: Data | null = null,
  target: Location = {},
  build = 'B-104',
  working = '',
  note = '',
  isError = false
let last: Receipt | null = null,
  chosen: Set<string> | null = null,
  graphCleanup: (() => void) | null = null
let pending: { previewId: string; expires: string; revision: number } | null = null
let repeat: { build: string; key: string; id: string } | null = null
let stepIndex = 0,
  follow = true,
  lastMoment = '',
  previousKey = ''
let revision = 0,
  watchDeadline = 0,
  watchTimer = 0,
  startup = 0,
  connected = false
const selectKey = () => ({
  capabilityId: data!.selected!.artifact.id,
  version: data!.selected!.artifact.version,
})
const action = (name: string, label: string, primary = false) =>
  '<button type="button" id="' +
  name +
  '" class="' +
  (primary ? 'primary' : 'quiet') +
  '">' +
  h(label) +
  '</button>'
const live = document.getElementById('announce')!
function announce(s: string) {
  live.textContent = s
}
function accept(next: Data) {
  const old = data?.selected
  if (
    old?.artifact.contentHash !== next.selected?.artifact.contentHash ||
    data?.source?.traceId !== next.source?.traceId
  ) {
    last = null
    chosen = null
    pending = null
    repeat = null
    if (data?.source?.traceId !== next.source?.traceId) {
      stepIndex = 0
      follow = true
      lastMoment = ''
    }
  } else if (old?.revision !== next.selected?.revision) {
    chosen = null
    pending = null
  }
  if (last && next.operator && !next.receipts.some((r) => r.executionId === last?.executionId))
    last = null
  if (next.experiment) {
    const p = next.experiment.pending
    pending = p
      ? { previewId: p.id, expires: p.expires, revision: next.selected?.revision ?? 0 }
      : null
  }
  data = next
  target = next.tracking
    ? { traceId: next.tracking }
    : next.selected
      ? { selection: selectKey() }
      : {}
}
class ToolError extends Error {
  reason: string
  constructor(reason: string, message: string) {
    super(message)
    this.reason = reason
  }
}
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await app.callServerTool({ name, arguments: args }).catch((err: unknown) => {
    if (err instanceof Error && /\b(401|403)\b|unauthori[sz]ed|invalid_token/i.test(err.message))
      throw new ToolError('authorization_revoked', recovery('authorization_revoked'))
    throw err
  })
  if (r.isError) {
    if (r._meta?.['mcp/www_authenticate'])
      throw new ToolError('authorization_revoked', recovery('authorization_revoked'))
    let reason = 'operation_failed',
      message =
        'The server could not finish this request. Refresh Myelin to check the last confirmed state.'
    try {
      const parsed = JSON.parse((r.content?.[0] as { text?: string })?.text ?? '')
      reason = parsed.reason
      message = parsed.message ?? recovery(reason)
    } catch {}
    throw new ToolError(reason, message)
  }
  if (name === 'myelin_experiment' && r._meta?.['myelin/panel'])
    return r._meta['myelin/panel'] as Record<string, unknown>
  if (!r.structuredContent)
    throw new Error('No confirmed result arrived. Check the latest records.')
  return r.structuredContent
}
async function refresh(where: Location = target) {
  const ticket = ++revision
  const v = await call('inspect_workspace', where)
  if (ticket === revision) accept(v as Data)
}
function fail(e: unknown) {
  if (
    e instanceof ToolError &&
    [
      'authorization_revoked',
      'trace_unavailable',
      'capability_unavailable',
      'repository_out_of_scope',
    ].includes(e.reason)
  ) {
    data = null
    last = null
    chosen = null
    pending = null
    target = {}
    watchDeadline = 0
  }
  note =
    e instanceof ToolError
      ? e.message
      : 'The connection was interrupted. Refresh to check the last confirmed record.'
  isError = true
  announce(note)
}
async function perform(label: string, fn: () => Promise<void>) {
  if (working) return
  revision++
  working = label
  note = ''
  isError = false
  announce(label)
  render()
  try {
    await fn()
  } catch (e) {
    fail(e)
  } finally {
    working = ''
    render()
    schedule()
  }
}
function scopeChoices() {
  const c = data!.selected!,
    options = data!.repositories.filter((r) => c.artifact.resourceScope.includes(r))
  return (
    '<fieldset><legend>Where it can run</legend>' +
    options
      .map(
        (r) =>
          '<label class="check"><input type="checkbox" name="repo" value="' +
          h(r) +
          '" ' +
          ((chosen ?? new Set(c.scope)).has(r) ? 'checked' : '') +
          '>' +
          h(r) +
          '</label>',
      )
      .join('') +
    '</fieldset>'
  )
}
function controls() {
  if (data?.experiment) return trialControls(data)
  const d = data!,
    c = d.selected,
    t = d.source
  const job = t?.jobs.at(-1)
  if (job && !job.finished && Date.now() - Date.parse(job.started) < 180000)
    return '<p>The service has started this request. Its result will appear when recorded.</p>'
  if (!c) {
    if (!t)
      return '<p>In ChatGPT, ask “Investigate failed build B-101.” Myelin can record the steps and use them to build a reusable procedure.</p>'
    if (!t.closed) return '<p>Follow the recorded reads below as the investigation continues.</p>'
    return (
      '<p>The investigation is saved. Creating a procedure uses the configured AI compiler.</p>' +
      (d.operator
        ? action('compile', 'Create and test procedure', true)
        : '<p>A paired operator can create the procedure.</p>')
    )
  }
  if (!d.compatible)
    return '<p>A tool has changed since testing. Investigate again and generate a new version.</p>'
  if (c.state === 'DRAFT')
    return (
      '<p>' +
      (c.validation
        ? 'Some cases failed. Inspect the expected and actual results below. A corrected program needs its own version.'
        : 'The program was generated. Check how it behaves on independently written cases.') +
      '</p>' +
      (!c.validation && d.operator ? action('validate', 'Run independent tests', true) : '')
    )
  if (c.state === 'DISABLED')
    return '<p>The operator disabled this version. Review another version or ask ChatGPT to learn a new procedure.</p>'
  if (c.state === 'VALIDATED')
    return (
      '<p>' +
      (d.operator
        ? (c.validation?.cases.filter((x) => x.passed).length ?? 0) +
          ' independent tests passed. Choose where this version may read build records. You will review the exact change before granting access.'
        : 'A paired operator must grant access before this version can run.') +
      '</p>' +
      (d.operator ? scopeChoices() + action('activate', 'Review and approve', true) : '')
    )
  const scope = c.scope.length ? c.scope.map(h).join(', ') : 'no repositories'
  return (
    '<p>Approved for <strong>' +
    scope +
    '</strong>. ' +
    (c.artifact.objective === 'triage'
      ? 'Reads builds and incident records. An incident recommendation leaves the incident list untouched.'
      : 'Reads builds and known failure signatures.') +
    '</p>' +
    (c.scope.length
      ? '<div id="run-form" role="group" aria-label="Run a build investigation"><label for="build">Build ID</label><div class="runline"><input id="build" required pattern="B-[0-9]{3,6}" maxlength="8" aria-describedby="format" value="' +
        h(build) +
        '"><button id="run" type="button" class="primary">Run investigation</button></div><small id="format">Use a synthetic build ID such as B-104.</small></div>'
      : '') +
    (d.operator
      ? c.scope.length
        ? fold(
            'access',
            'Manage permissions',
            scopeChoices() +
              action('scope', 'Review access change') +
              action('disable', 'Remove permission'),
          )
        : scopeChoices() + action('scope', 'Review access change', true)
      : '')
  )
}
function render() {
  const opened = new Set(
    Array.from(root.querySelectorAll<HTMLDetailsElement>('details[open]'), (x) => x.id),
  )
  const focused = (document.activeElement as HTMLElement | null)?.id
  graphCleanup?.()
  graphCleanup = null
  const d = data,
    c = d?.selected,
    t = d?.source
  const brand =
    '<header><strong class="brand"><span aria-hidden="true" class="mark">╱╱╱</span> Myelin</strong><span>Synthetic CI</span></header>'
  const message = working || note
  const notice = message
    ? '<p class="notice ' + (isError ? 'bad' : '') + '">' + h(message) + '</p>'
    : ''
  if (!d) {
    root.innerHTML =
      '<main>' +
      brand +
      '<h1>Open Myelin</h1>' +
      notice +
      (connected
        ? action('refresh', 'Reconnect to Myelin', true)
        : '<p>Connecting to the conversation…</p>') +
      '</main>'
    attach()
    return
  }
  const latest = (last ?? d.experiment?.selectedRun ?? d.receipts[0]) as Receipt | undefined
  const job = t?.jobs.at(-1)
  const label =
    job && !job.finished && Date.now() - Date.parse(job.started) < 180000
      ? job.stage === 'compile'
        ? 'Creating the program'
        : 'Testing the program'
      : job?.outcome === 'failed' && !c
        ? 'Program could not be created'
        : c
          ? readiness(c, d.compatible)
          : t
            ? t.closed
              ? 'Investigation saved'
              : 'Learning from this build'
            : 'First investigation'
  const v = c?.validation
  const name = procedureName(c?.artifact.objective ?? t?.objective ?? 'triage')
  const lead = c
    ? t
      ? 'A previous ' +
        (t.acquisition.startsWith('ChatGPT') ? 'ChatGPT ' : '') +
        'investigation of ' +
        h(t.buildId) +
        ' became a procedure you can inspect.'
      : 'Myelin generated this procedure from a recorded investigation.'
    : 'See what the investigation discovers, one recorded action at a time.'
  const picker =
    !d.experiment && d.catalog.length
      ? '<label class="select" for="choose">Procedure <select id="choose">' +
        (!c ? '<option selected value="">Following investigation</option>' : '') +
        d.catalog
          .map(
            (k) =>
              '<option value="' +
              h(k.capabilityId) +
              '|' +
              k.version +
              '" ' +
              (k.capabilityId === c?.artifact.id && k.version === c.artifact.version
                ? 'selected'
                : '') +
              '>' +
              h(procedureName(k.capabilityId)) +
              ' · v' +
              k.version +
              '</option>',
          )
          .join('') +
        '</select></label>'
      : ''
  const stage =
    c?.state === 'ACTIVE' ? 3 : c?.state === 'VALIDATED' || c?.state === 'DISABLED' ? 2 : c ? 1 : 0
  const stages =
    '<ol class="lifecycle" aria-label="Procedure lifecycle">' +
    ['Learn', 'Test', 'Approve', 'Reuse']
      .map((x, i) => '<li ' + (stage === i ? 'aria-current="step"' : '') + '>' + x + '</li>')
      .join('') +
    '</ol>'
  const prompt =
    latest && ['ESCALATED', 'UNKNOWN'].includes(latest.result.status)
      ? 'Investigate the unresolved Myelin result for ' +
        latest.buildId +
        ', execution ' +
        latest.executionId +
        '. Review the evidence and recommend a response.'
      : ''
  const handoff = prompt
    ? app.getHostCapabilities()?.message?.text
      ? action('ask-agent', 'Ask ChatGPT to investigate')
      : fold('ask-prompt', 'Continue in ChatGPT', '<p>' + h(prompt) + '</p>')
    : ''
  const pendingCopy = pending
    ? '<aside class="notice"><b>Approval requested</b><p>Review the exact terms in the operator window. The recorded permission will appear here after confirmation.</p>' +
      (d.reviewOrigin
        ? action('review', 'Open permission review')
        : '<p>In the operator terminal run <code>npm run operator -- approve ' +
          h(pending.previewId) +
          '</code>.</p>') +
      action('refresh-pending', 'Check approval') +
      '</aside>'
    : ''
  const sourceTitle = t ? 'First encounter · ' + t.buildId : 'First encounter'
  const observations = t?.observations ?? []
  const discoveries = observations
    .filter((o) => o.outcome === 'SUCCEEDED')
    .map((o) =>
      o.op === 'read_build'
        ? o.result.fingerprint
        : o.op === 'lookup_error_signature'
          ? o.result.classification
            ? String(o.result.classification).replaceAll('_', ' ')
            : 'Unfamiliar failure'
          : o.op === 'find_existing_incident'
            ? (o.result.incidentId ?? 'No incident found')
            : null,
    )
    .filter(Boolean)
  const route = discoveries.length
    ? '<ol class="route" aria-label="What the agent discovered">' +
      discoveries.map((x) => '<li>' + h(x) + '</li>').join('') +
      '</ol>'
    : ''
  const summary = t
    ? t.observations.length +
      ' recorded ' +
      (t.observations.length === 1 ? 'read' : 'reads') +
      (c ? ' became a program with ' + c.artifact.workflow.nodes.length + ' instructions.' : '.')
    : 'Source records require access to the original investigation.'
  const comparison =
    '<section class="comparison" aria-label="First investigation and reuse"><div><p class="eyeline">First encounter · Agent</p><h2>' +
    h(t?.buildId ?? 'Original investigation') +
    '</h2><p>' +
    h(summary) +
    '</p>' +
    route +
    '</div><div><p class="eyeline">Reuse · Tested software</p><h2>' +
    h(latest ? latest.buildId : 'Next build') +
    '</h2><p>' +
    h(
      latest
        ? outcome(latest).label +
            ' · ' +
            latest.toolCalls +
            ' tool reads · ' +
            latest.workerModelCalls +
            ' additional worker AI calls.'
        : c?.state === 'ACTIVE'
          ? 'Ready to read the next build from current records.'
          : 'Reuse becomes available after testing and approval.',
    ) +
    '</p></div></section>'
  const approvals = c
    ? '<p>' +
      h(readiness(c, d.compatible)) +
      '. ' +
      (d.approval
        ? 'Latest permission change by the paired ' +
          h(d.approval.actor) +
          ' · ' +
          stamp(d.approval.at) +
          '.'
        : 'No authorization record is visible for this version.') +
      '</p>'
    : ''
  const sequence = moments(d, latest)
  const key = t?.traceId ?? c?.artifact.contentHash ?? ''
  if (previousKey !== key) {
    stepIndex = 0
    previousKey = key
    follow = true
  }
  if (d.tracking && follow) stepIndex = sequence.length - 1
  stepIndex = Math.max(0, Math.min(stepIndex, sequence.length - 1))
  const m = sequence[stepIndex]
  const player = m
    ? '<section class="player" aria-label="Recorded sequence"><div class="player-head"><h2>Follow the evidence</h2><span>Step ' +
      (stepIndex + 1) +
      ' of ' +
      sequence.length +
      '</span></div><article><p class="eyeline">' +
      h(m.who) +
      '</p><h3 class="step-title">' +
      h(m.title) +
      '</h3><p>' +
      h(m.evidence) +
      '</p><p class="muted">' +
      h(m.why) +
      '</p>' +
      fold('moment-' + stepIndex, 'Inspect this record', rawRecord(m.record)) +
      '</article><div class="player-controls"><button id="prev" ' +
      (stepIndex === 0 ? 'disabled' : '') +
      '>Previous step</button><button id="next" ' +
      (stepIndex === sequence.length - 1 ? 'disabled' : '') +
      '>Next step</button></div></section>'
    : ''
  if (d.tracking && m && m.title !== lastMoment) {
    announce(m.title + '. ' + m.evidence)
    lastMoment = m.title
  }
  const trail =
    '<section class="story"><h2>How this became reusable</h2>' +
    fold('first', sourceTitle, firstEncounter(d)) +
    (c
      ? fold(
          'program',
          'The generated program · ' + c.artifact.workflow.nodes.length + ' instructions',
          program(d),
        ) +
        fold(
          'tests',
          'Independent tests' +
            (v
              ? ' · ' + v.cases.filter((x) => x.passed).length + ' of ' + v.cases.length + ' passed'
              : ''),
          tests(d),
        ) +
        fold('permission', 'Authorization · version ' + c.artifact.version, approvals)
      : '') +
    '</section>'
  const history = c
    ? fold(
        'history',
        'Execution history and measured impact',
        useOverTime(d) + d.receipts.map((r) => resultCard(r as Receipt, false)).join(''),
      )
    : ''
  const result = latest ? resultCard(latest) + handoff : ''
  root.innerHTML =
    '<main>' +
    brand +
    '<h1>' +
    h(d.experiment ? 'Can one investigation help solve the next?' : name) +
    '</h1><p class="lead">' +
    (d.experiment
      ? 'Start with a broken update. See what the team discovers, then decide what Myelin may reuse.'
      : lead) +
    '</p>' +
    stages +
    (last ? result : '') +
    '<section class="decision" aria-label="Next action"><p class="eyeline">' +
    (c ? 'Version ' + c.artifact.version : 'Recorded activity') +
    '</p><h2 id="state">' +
    h(d.experiment ? trialTitles[d.experiment.phase] : label) +
    '</h2>' +
    notice +
    pendingCopy +
    (!pending ? controls() : '') +
    '</section>' +
    (last ? '' : result) +
    comparison +
    player +
    trail +
    (d.experiment ? trialImpact(d) : '') +
    history +
    '<footer>' +
    picker +
    action('refresh', 'Refresh') +
    '</footer></main>'
  for (const el of root.querySelectorAll<HTMLDetailsElement>('details'))
    if (opened.has(el.id) || (!c && el.id === 'first')) el.open = true
  attach()
  if (working)
    for (const el of root.querySelectorAll<HTMLInputElement>('button,input,select'))
      el.disabled = true
  if (focused) {
    const el = document.getElementById(focused)
    if (el && !el.hasAttribute('disabled')) el.focus({ preventScroll: true })
  }
}
async function openReview() {
  if (!pending || !data?.reviewOrigin) return
  const r = await app.openLink({ url: data.reviewOrigin + '/review/' + pending.previewId })
  if (r.isError) throw new Error('Review window unavailable')
}
function attach() {
  const click = (id: string, fn: () => void) => {
    const b = document.getElementById(id)
    if (b) b.onclick = fn
  }
  for (const [id, n] of [
    ['prev', -1],
    ['next', 1],
  ] as const)
    click(id, () => {
      follow = false
      stepIndex += n
      render()
      const title = root.querySelector('.step-title')
      if (title) announce(title.textContent ?? '')
    })
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-round]'))
    b.onclick = () =>
      void perform('Checking this experiment…', async () => {
        const action = b.dataset.round!,
          id = data!.experiment!.id
        let done = false,
          handle = 0
        async function followWork() {
          if (done) return
          try {
            await refresh({ traceId: data!.experiment!.traceId })
            if (!done) render()
          } catch {}
          if (!done) handle = window.setTimeout(followWork, 1500)
        }
        if (action === 'teach') {
          working = 'Generating and independently testing the program…'
          announce(working)
          render()
          handle = window.setTimeout(followWork, 900)
        }
        try {
          const snapshot = (await call('myelin_experiment', { action, experimentId: id })) as Data
          done = true
          revision++
          accept(snapshot)
          if (['approve', 'restrict', 'restore'].includes(action) && pending) await openReview()
          if (['again', 'different', 'unknown'].includes(action) && snapshot.receipts[0]) {
            last = (snapshot.experiment?.selectedRun ?? snapshot.receipts[0]) as Receipt
            follow = false
            stepIndex = moments(snapshot, last).length - 1
            announce(outcome(last).label + '. ' + outcome(last).summary)
          }
          if (action === 'scale') note = 'The projections are shown under This experiment.'
        } finally {
          done = true
          clearTimeout(handle)
        }
      })
  const reload = () =>
    void perform('Checking the current records…', async () => {
      await refresh()
      watchDeadline = Date.now() + 90000
      announce('Current records loaded.')
    })
  click('refresh', reload)
  click('refresh-pending', reload)
  click(
    'ask-agent',
    () =>
      void perform('Sending the selected investigation to ChatGPT…', async () => {
        const r = last ?? data?.receipts[0]
        if (!r || !['ESCALATED', 'UNKNOWN'].includes(r.result.status)) return
        const reply = await app.sendMessage({
          role: 'user',
          content: [
            {
              type: 'text',
              text:
                'Investigate the unresolved Myelin result for ' +
                r.buildId +
                ', execution ' +
                r.executionId +
                '. Review the evidence and recommend a response.',
            },
          ],
        })
        note = reply.isError
          ? 'The host declined the message. Ask ChatGPT to investigate execution ' +
            r.executionId +
            '.'
          : 'The investigation request was sent to the conversation. The execution remains unresolved.'
        announce(note)
      }),
  )
  click('review', () => void perform('Opening the permission review…', openReview))
  const picker = root.querySelector<HTMLSelectElement>('#choose')
  if (picker)
    picker.onchange = () => {
      const [capabilityId, v] = picker.value.split('|')
      void perform('Opening this version…', () =>
        refresh({ selection: { capabilityId, version: Number(v) } }),
      )
    }
  for (const i of root.querySelectorAll<HTMLInputElement>('[name=repo]'))
    i.onchange = () => {
      chosen = new Set(
        Array.from(
          root.querySelectorAll<HTMLInputElement>('[name=repo]:checked'),
          (el) => el.value,
        ),
      )
    }
  for (const change of ['activate', 'scope', 'disable'])
    click(
      change,
      () =>
        void perform('Preparing your permission review…', async () => {
          const c = data!.selected!,
            args = change === 'disable' ? {} : { repositories: [...(chosen ?? new Set(c.scope))] }
          const p = await call('preview_change', { ...selectKey(), action: change, ...args })
          pending = {
            previewId: String(p.previewId),
            expires: String(p.expires),
            revision: c.revision,
          }
          await openReview()
        }),
    )
  const input = root.querySelector<HTMLInputElement>('#build')
  if (input)
    input.oninput = () => {
      build = input.value
      input.setCustomValidity('')
    }
  if (input)
    input.oninvalid = () =>
      input.setCustomValidity('Enter B- followed by three to six digits, such as B-104.')
  if (input)
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        document.getElementById('run')?.click()
      }
    }
  click('run', () => {
    if (!input?.reportValidity()) return
    void perform('Reading the current build…', async () => {
      const key = selectKey(),
        identity = key.capabilityId + '|' + key.version
      if (!repeat || repeat.build !== build || repeat.key !== identity)
        repeat = { build, key: identity, id: 'panel-' + crypto.randomUUID() }
      const r = (await call('run_capability', {
        ...key,
        buildId: build,
        eventId: repeat.id,
      })) as Receipt
      repeat = null
      last = r
      follow = false
      stepIndex = moments(data!, r).length - 1
      announce(outcome(r).label + '. ' + outcome(r).summary)
      working = 'Updating execution history…'
      render()
      root.querySelector<HTMLElement>('.result h3')?.focus({ preventScroll: true })
      try {
        await refresh()
      } catch (e) {
        if (e instanceof ToolError) throw e
        note = 'The result was received. Refresh to update workspace history.'
      }
    })
  })
  click(
    'compile',
    () =>
      void perform('Generating a program from the recorded reads…', async () => {
        const traceId = data!.source!.traceId
        let a: Record<string, unknown>
        try {
          a = await call('compile_capability', { traceId })
        } catch (e) {
          await refresh({ traceId })
          throw e
        }
        const k = { capabilityId: String(a.id), version: Number(a.version) }
        await refresh({ selection: k })
        working = 'Program saved. Running independent tests…'
        announce(working)
        render()
        try {
          await call('validate_capability', k)
        } finally {
          await refresh({ selection: k })
        }
      }),
  )
  click(
    'validate',
    () =>
      void perform('Running independent tests…', async () => {
        await call('validate_capability', selectKey())
        await refresh()
      }),
  )
  const g = document.getElementById('program') as HTMLDetailsElement | null
  if (g && data?.selected) {
    const draw = () => {
      if (g.open && !graphCleanup)
        graphCleanup = drawGraph(
          document.getElementById('graph-view')!,
          data!.selected!.artifact.workflow,
        )
    }
    g.ontoggle = draw
    draw()
  }
}
function schedule() {
  clearTimeout(watchTimer)
  if (!data || document.hidden || working) return
  if (pending && Date.parse(pending.expires) <= Date.now()) {
    pending = null
    note = 'This review expired. Request a fresh review to continue.'
    render()
    return
  }
  if (
    !pending &&
    !(data.tracking && watchDeadline > Date.now() && data.selected?.state !== 'ACTIVE')
  )
    return
  watchTimer = window.setTimeout(
    async () => {
      if (working) return
      try {
        await refresh()
        render()
      } catch (e) {
        fail(e)
        render()
        return
      }
      schedule()
    },
    pending ? 2500 : 1800,
  )
}
function returned() {
  if (!document.hidden && !working && pending) {
    void perform('Checking your approval…', () => refresh())
  } else schedule()
}
window.addEventListener('focus', returned)
document.addEventListener('visibilitychange', returned)
function theme(ctx: ReturnType<App['getHostContext']>) {
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme)
    document.documentElement.dataset.theme = ctx.theme
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
}
app.addEventListener('hostcontextchanged', theme)
app.ontoolresult = (r) => {
  const view = (r._meta?.['myelin/panel'] ?? r.structuredContent) as Data | undefined
  if (view && 'catalog' in view) {
    clearTimeout(startup)
    revision++
    accept(view)
    watchDeadline = Date.now() + 90000
    render()
    schedule()
  }
}
try {
  await app.connect()
  connected = true
  theme(app.getHostContext())
  if (!data)
    startup = window.setTimeout(() => {
      if (!data) void perform('Opening the workspace…', () => refresh({}))
    }, 650)
} catch {
  note =
    'The conversation connection could not open. Close this panel and open Myelin again in ChatGPT.'
  isError = true
  render()
}

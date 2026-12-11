import type { z } from 'zod'
import type { PanelData } from '../src/panel.ts'
import type { Receipt } from '../src/capabilities.ts'
import { elapsed, observedFinding, operation, outcome, words } from '../src/experience.ts'
export type Data = z.infer<typeof PanelData>
export const h = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  )
export const raw = (v: unknown) => '<pre>' + h(JSON.stringify(v, null, 2)) + '</pre>'
export const fold = (id: string, title: string, body: string) =>
  '<details id="' + h(id) + '"><summary>' + h(title) + '</summary>' + body + '</details>'
export const stamp = (at: string) =>
  '<time datetime="' +
  h(at) +
  '">' +
  h(
    new Date(at).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }),
  ) +
  '</time>'
const row = (title: string, body: string) =>
  '<li><strong>' + h(title) + '</strong><div>' + body + '</div></li>'
export function firstEncounter(d: Data) {
  const t = d.source
  if (!t) return '<p>The original investigation is unavailable to this connection.</p>'
  const reads = t.observations
    .map((o) =>
      row(
        operation[o.op] ?? o.op,
        '<p>' +
          h(observedFinding(o.op, o.result, o.outcome)) +
          '</p>' +
          fold('observation-' + o.seq, 'Tool record · ' + elapsed(o.durationMs), raw(o)),
      ),
    )
    .join('')
  const jobs = t.jobs
    .map((j, i) =>
      row(
        j.stage === 'compile' ? 'Generate the program' : 'Run the independent tests',
        '<p>' +
          h(
            j.outcome === 'failed'
              ? 'The request failed. Inspect the investigation before retrying.'
              : j.finished
                ? 'The request returned. The program and test results appear below.'
                : 'The service recorded a start. Completion is unconfirmed.',
          ) +
          '</p>' +
          stamp(j.started) +
          (j.finished ? ' · ' + h(elapsed(Date.parse(j.finished) - Date.parse(j.started))) : ''),
      ),
    )
    .join('')
  return (
    '<p class="source">' +
    h(t.acquisition) +
    ' · ' +
    stamp(t.created) +
    '</p><ol class="trail">' +
    row(
      'Investigate ' + t.buildId,
      '<p>' +
        (t.objective === 'triage'
          ? 'Find the cause and check for an existing incident.'
          : 'Identify the type of failure.') +
        '</p>',
    ) +
    reads +
    jobs +
    '</ol>' +
    (t.closed
      ? '<p class="muted">Investigation closed ' + stamp(t.closed) + '.</p>'
      : '<p role="status">Waiting for the next recorded action.</p>') +
    fold(
      'trace-id',
      'Investigation details',
      raw({ traceId: t.traceId, created: t.created, closed: t.closed, objective: t.objective }),
    )
  )
}
export function program(d: Data) {
  const c = d.selected
  if (!c) return ''
  const a = c.artifact
  return (
    '<p>The program takes a new build ID. It reads the build when you run it. Select a step to inspect the exact instruction.</p><div class="dag" id="graph-view" aria-label="Executable program"></div><pre id="graph-detail" aria-live="polite" hidden></pre>' +
    fold(
      'instructions',
      'Program, branches and version fingerprint',
      raw(a.workflow) +
        raw({
          contentHash: a.contentHash,
          generated: a.created,
          model: a.provenance.model,
          observationIds: a.provenance.observationIds,
          sourceHash: a.provenance.traceHash,
          toolContracts: a.toolContracts,
          input: a.inputContract,
          output: a.outputContract,
          limits: a.limits,
          permissions: a.requiredPermissions,
        }),
    )
  )
}
export function tests(d: Data) {
  const v = d.selected?.validation
  if (!v) return '<p>Independent testing has not completed for this version.</p>'
  return (
    '<p>' +
    v.cases.filter((x) => x.passed).length +
    ' of ' +
    v.cases.length +
    ' cases matched independently written expectations. Tested ' +
    stamp(v.at) +
    ' in ' +
    h(elapsed(v.ms)) +
    '.</p>' +
    '<ul class="checks">' +
    v.cases
      .map(
        (t, i) =>
          '<li>' +
          fold(
            'test-' + i,
            (t.passed ? 'Passed · ' : 'Failed · ') + t.name,
            raw({ expected: t.expected, actual: t.actual }),
          ) +
          '</li>',
      )
      .join('') +
    '</ul>'
  )
}
export function resultCard(r: Receipt, deep = true) {
  const o = outcome(r)
  const steps = r.steps
    .map((s, i) =>
      row(
        operation[s.op] ?? s.op,
        '<p>' +
          h(
            s.outputs &&
              ['read_build', 'lookup_error_signature', 'find_existing_incident'].includes(s.op)
              ? observedFinding(s.op, s.outputs, 'SUCCEEDED')
              : s.next
                ? 'Continued to ' + s.next
                : s.op === 'finish' && r.result.status === 'SUCCEEDED'
                  ? 'The current records supported the conclusion.'
                  : s.node,
          ) +
          '</p>' +
          fold('step-' + r.executionId + '-' + i, 'Instruction record · ' + elapsed(s.ms), raw(s)),
      ),
    )
    .join('')
  const verified =
    r.result.status === 'SUCCEEDED'
      ? '<p>Checked the conclusion against build revision ' +
        h(r.buildVersion) +
        ' and current records before saving it.</p>'
      : ''
  return (
    '<article class="result ' +
    o.tone +
    '"><p class="eyeline">' +
    h(r.buildId) +
    ' · Version ' +
    r.version +
    '</p><h3 tabindex="-1">' +
    h(o.label) +
    '</h3><p>' +
    h(o.summary) +
    '</p>' +
    '<p class="measure">' +
    r.workerModelCalls +
    ' additional AI calls inside the worker · ' +
    h(elapsed(r.ms)) +
    ' worker time</p>' +
    (deep
      ? fold(
          'record-' + r.executionId,
          'What the worker did',
          verified +
            (steps
              ? '<ol class="trail">' + steps + '</ol>'
              : '<p>No step details are available for this result.</p>') +
            raw({
              executionId: r.executionId,
              at: r.at,
              version: r.version,
              artifactHash: r.artifactHash,
              repo: r.repo,
              reason: r.reason,
              reads: r.toolCalls,
              buildRevision: r.buildVersion,
            }),
        )
      : '') +
    '</article>'
  )
}
export function useOverTime(d: Data) {
  const t = d.totals
  let body = t
    ? '<p><b>' +
      t.completed +
      ' completed</b> in ' +
      t.runs +
      ' recorded runs for this version in the shared demo. ' +
      t.escalated +
      ' needed investigation. ' +
      t.denied +
      ' were denied. The worker made ' +
      t.workerCalls +
      ' additional AI calls across these runs.</p>'
    : '<p>Workspace history is available to the paired operator.</p>'
  if (d.benchmark) {
    const b = d.benchmark,
      a = b.arms.agent_sol as { modelCalls: number },
      c = b.arms.compiled as { modelCalls: number; completed: number }
    body +=
      '<p>In a separate ' +
      b.caseCount +
      '-build benchmark, individual agent requests used ' +
      a.modelCalls +
      ' model calls. Running this tested version used ' +
      c.modelCalls +
      ' inside the worker and completed ' +
      c.completed +
      ' tasks. ChatGPT, learning and exception review have separate costs.</p>' +
      fold(
        'benchdata',
        'Benchmark records for this version',
        raw({ at: b.at, artifactHash: b.artifactHash, arms: b.arms, lifecycle: b.lifecycle }),
      )
  }
  if (d.eventProof)
    body += fold(
      'events',
      'Recorded exception delivery',
      '<p>The independent receiver recorded ' +
        d.eventProof.statuses.map((v) => 'HTTP ' + h(v)).join(' → ') +
        '. ' +
        (d.eventProof.verified ? 'It verified the signatures.' : 'Verification was incomplete.') +
        ' Native Dot investigation remains unverified.</p>',
    )
  return body
}
export type Moment = { who: string; title: string; evidence: string; why: string; record?: unknown }
export function moments(d: Data, r?: Receipt): Moment[] {
  const c = d.selected,
    t = d.source
  const list: Moment[] = []
  if (t) {
    list.push({
      who: 'Incoming task',
      title: 'Investigate ' + t.buildId,
      evidence:
        'The investigation was recorded at ' + new Date(t.created).toLocaleTimeString() + '.',
      why: 'The build ID ties every observation to the same task.',
      record: { traceId: t.traceId, objective: t.objective, created: t.created },
    })
    for (const o of t.observations)
      list.push({
        who: 'Agent · observed tool call',
        title: operation[o.op] ?? o.op,
        evidence: observedFinding(o.op, o.result, o.outcome),
        why:
          (
            {
              read_build:
                'The build supplies the repository and failure signature for the next read.',
              lookup_error_signature:
                'A known signature gives the investigation a classification it can check.',
              find_existing_incident:
                'Checking for a current incident avoids recommending a duplicate.',
            } as Record<string, string>
          )[o.op] ?? 'The tool result is recorded.',
        record: o,
      })
  }
  const j = t?.jobs.at(-1)
  if (j && (!j.finished || j.outcome === 'failed'))
    list.push({
      who: 'Service activity',
      title: j.stage === 'compile' ? 'Generating reusable software' : 'Running independent tests',
      evidence: j.finished
        ? 'This request failed.'
        : 'The service recorded a start at ' +
          new Date(j.started).toLocaleTimeString() +
          '. Completion is unconfirmed.',
      why: 'Only a saved program with passing tests can advance to approval.',
      record: j,
    })
  if (c) {
    const a = c.artifact,
      g = d.generation
    list.push({
      who: 'AI compiler',
      title: 'The build ID became an input',
      evidence:
        'Version ' +
        a.version +
        ' has ' +
        a.workflow.nodes.length +
        ' executable instructions. The first instruction is ' +
        (operation[a.workflow.nodes.find((n) => n.id === a.workflow.entry)?.op ?? ''] ??
          a.workflow.entry) +
        '.',
      why:
        'The same program can read a different build and follow a different branch.' +
        (g
          ? ' Generation used ' +
            g.calls +
            ' measured model call' +
            (g.calls === 1 ? '' : 's') +
            ' in ' +
            elapsed(g.ms) +
            '.'
          : ''),
      record: {
        input: a.workflow.input,
        entry: a.workflow.entry,
        graph: a.workflow.nodes,
        contentHash: a.contentHash,
        compiler: a.provenance.model,
        usage: g,
      },
    })
    if (c.validation)
      list.push({
        who: 'Independent tests',
        title: c.validation.passed
          ? 'The expected outcomes matched'
          : 'Testing found a wrong outcome',
        evidence:
          c.validation.cases.filter((x) => x.passed).length +
          ' of ' +
          c.validation.cases.length +
          ' cases passed in ' +
          elapsed(c.validation.ms) +
          '.',
        why: 'These cases were written independently of the generated program. A failing version stays in draft.',
        record: c.validation,
      })
    if (d.approval)
      list.push({
        who: 'Human authorization',
        title: d.approval.action === 'disable' ? 'Permission removed' : 'Permission recorded',
        evidence:
          'The paired ' +
          d.approval.actor +
          ' authorized the ' +
          d.approval.action +
          ' change. Current scope: ' +
          (c.scope.join(', ') || 'no repositories') +
          '.',
        why: 'The worker checks the approved version and current repository access before reuse.',
        record: d.approval,
      })
  }
  if (r) {
    list.push({
      who: 'Incoming task · Reuse',
      title: 'Investigate ' + r.buildId,
      evidence: 'This request used version ' + r.version + '.',
      why: 'The worker starts from the new build ID and reads current records.',
      record: { executionId: r.executionId, at: r.at, version: r.version },
    })
    for (const step of r.steps.filter((s) => s.op !== 'finish' && s.op !== 'escalate'))
      list.push({
        who: 'Tested software',
        title: operation[step.op] ?? step.op,
        evidence:
          step.outputs && step.op !== 'branch'
            ? observedFinding(step.op, step.outputs, 'SUCCEEDED')
            : step.next
              ? 'The recorded branch continued to ' + step.next + '.'
              : 'This instruction ran in ' + elapsed(step.ms) + '.',
        why:
          step.op === 'branch'
            ? 'A tested condition determines the next instruction.'
            : 'The worker used an allowed read operation.',
        record: step,
      })
    const o = outcome(r)
    list.push({
      who:
        r.result.status === 'DENIED'
          ? 'Permission check'
          : r.result.status === 'SUCCEEDED'
            ? 'Current-state verification'
            : 'Exception handling',
      title: o.label,
      evidence: o.summary,
      why:
        r.result.status === 'SUCCEEDED'
          ? 'The worker rechecked the result against build revision ' +
            r.buildVersion +
            ' before recording completion.'
          : r.result.status === 'DENIED'
            ? 'The worker withheld data outside the current permission.'
            : 'The case stays unresolved until further investigation.',
      record: {
        executionId: r.executionId,
        reason: r.reason,
        workerMs: r.ms,
        workerModelCalls: r.workerModelCalls,
      },
    })
  }
  return list
}

import { fold, h, type Data } from './story.ts'
import { elapsed, observedFinding } from '../src/experience.ts'
const button = (action: string, text: string, primary = false) =>
  '<button type="button" data-round="' +
  action +
  '" class="' +
  (primary ? 'primary' : 'quiet') +
  '">' +
  h(text) +
  '</button>'
export function trialControls(d: Data) {
  const g = d.experiment!,
    c = d.selected,
    t = d.source
  if (g.cancelled)
    return '<p>The experiment ended. Ask ChatGPT to start another when you are ready.</p>'
  const caseResult =
    t?.observations
      .filter((o) => o.op !== 'read_build')
      .map((o) => observedFinding(o.op, o.result, o.outcome))
      .join(' ') ?? ''
  if (g.phase === 'investigate')
    return '<p>A team shipped an update. Its build failed. Can the team use an existing incident to understand what broke?</p><p>ChatGPT is using the build, signature and incident tools. Follow the recorded reads below.</p>'
  if (g.phase === 'teach')
    return (
      '<p>' +
      h(caseResult) +
      '</p><p>Would you like Myelin to turn those steps into software? This uses the AI compiler and runs independent tests.</p>' +
      button('teach', 'Teach Myelin this procedure', true)
    )
  if (g.phase === 'test')
    return (
      '<p>' +
      h(
        c?.validation && !c.validation.passed
          ? 'The program failed independent testing. Inspect the cases below. This version cannot run.'
          : 'The program is saved. Independent testing is needed before approval.',
      ) +
      '</p>' +
      (!c?.validation ? button('teach', 'Finish independent testing', true) : '')
    )
  if (g.phase === 'approve')
    return (
      '<p>' +
      h(c?.validation?.cases.filter((x) => x.passed).length) +
      ' independent cases passed. Allow this experiment to read builds and look up incidents in atlas? The procedure can recommend an action. Creating an incident would require separate approval.</p>' +
      button('approve', 'Review and approve', true)
    )
  if (!c?.scope.includes('atlas'))
    return (
      '<p>This experiment no longer has permission to read atlas. Try the familiar job again to see the decision.</p>' +
      button('again', 'Try without permission', true) +
      button('restore', 'Review restoring access')
    )
  if (g.phase === 'reuse')
    return (
      '<p>A different update has failed. Can the same procedure explain it using current records?</p>' +
      button('again', 'Give Myelin another problem', true)
    )
  return (
    '<p>Choose the next challenge for this experiment.</p>' +
    button('unknown', 'Try an unfamiliar failure', true) +
    button('different', 'Try another familiar build') +
    button('restrict', 'Review removing access') +
    button('scale', 'What if this ran a million times?')
  )
}
export function trialImpact(d: Data) {
  const g = d.experiment!,
    t = d.totals
  const cost = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: n < 1 ? 5 : 2,
    }).format(n)
  let body =
    '<section class="story"><h2>This experiment</h2><p>' +
    g.readCount +
    ' recorded agent reads' +
    (g.traceWallMs !== null
      ? ' across ' + h(elapsed(g.traceWallMs)) + ' between opening and closing the investigation'
      : '') +
    '. ChatGPT’s own model-call count is unavailable.</p>'
  if (t)
    body +=
      '<p>' +
      t.completed +
      ' completed, ' +
      t.escalated +
      ' unresolved, ' +
      t.denied +
      ' denied across ' +
      t.runs +
      ' recorded reuses. The worker made ' +
      t.workerCalls +
      ' additional AI calls. Each record shows its own worker time.</p>'
  if (g.scale)
    body +=
      '<h3>What repetition could cost</h3><p>Illustration using the separate 20-build benchmark. It assumes the same mix of recurring cases, exceptions and denials, one compilation, constant model prices and no hosting or labor costs.</p><div class="scrolltable"><table><caption>Projected API charges in US dollars</caption><tr><th>Jobs</th><th>Individual agent</th><th>Myelin</th><th>Full 20-job batches</th></tr>' +
      g.scale
        .map(
          (s) =>
            '<tr><td>' +
            s.requests.toLocaleString() +
            '</td><td>' +
            cost(s.individual) +
            '</td><td>' +
            cost(s.myelin) +
            '</td><td>' +
            (s.fullBatch === null ? 'No full batch' : cost(s.fullBatch)) +
            '</td></tr>',
        )
        .join('') +
      '</table></div><p>Queued batching was cheaper in the measured workload. Handwritten automation ran faster locally. Myelin generated its program from observed work. Frequent unfamiliar cases, maintenance and recompilation can change the comparison.</p>'
  return (
    body +
    '</section>' +
    (!g.cancelled
      ? fold(
          'end-trial',
          'End this experiment',
          '<p>End future actions in this experiment. Its records stay available.</p>' +
            button('cancel', 'End experiment'),
        )
      : '')
  )
}
export const trialTitles: Record<string, string> = {
  investigate: 'Figure it out',
  teach: 'Teach Myelin',
  test: 'Check the software',
  approve: 'Awaiting your permission',
  reuse: 'Try it again',
  challenge: 'Try to break it',
  cancelled: 'Experiment ended',
}

import { type Assessment, unresolved } from '../src/assessment.ts'
import { type connect } from './client.ts'
export async function programmed(c: Awaited<ReturnType<typeof connect>>, buildId: string) {
  const start = performance.now()
  const { traceId } = await c.call('begin_trace', { objective: 'triage', buildId })
  let toolCalls = 0
  const invoke = (name: string, args: Record<string, unknown>) => {
    toolCalls++
    return c.call(name, { ...args, traceId })
  }
  let result: Assessment
  try {
    const b = await invoke('read_build', { buildId })
    const args = { repo: b.repo, fingerprint: b.fingerprint }
    const sig = await invoke('lookup_error_signature', args)
    if (!sig.known) result = unresolved('ESCALATED')
    else {
      const inc = await invoke('find_existing_incident', args)
      result = {
        status: 'SUCCEEDED',
        action: inc.exists ? 'LINK_INCIDENT' : 'RECOMMEND_OPEN',
        classification: sig.classification,
        incidentId: inc.incidentId,
      }
    }
  } catch (e) {
    let status = 'FAILED'
    try {
      status = JSON.parse((e as Error).message).status
    } catch {}
    result = unresolved(status === 'DENIED' ? 'DENIED' : 'FAILED')
  }
  await c.call('complete_trace', { traceId })
  return { result, ms: performance.now() - start, traceId, toolCalls }
}

import { z } from 'zod'
import { active, capability, receipt, type Key } from './capabilities.ts'
import {
  authorized,
  canonical,
  hash,
  id,
  insist,
  now,
  operator,
  Stop,
  type Store,
  type Actor,
} from './store.ts'
import { normalize, Repo } from './tools.ts'
import { verify } from './runtime.ts'

export const Changes = z.enum(['activate', 'disable', 'scope', 'create_incident'])
type Change = z.infer<typeof Changes>
export type ChangeArgs = Key & { action: Change; repositories?: string[]; executionId?: string }
export function preview(s: Store, actor: Actor, args: ChangeArgs) {
  operator(actor)
  const c = capability(s, args)
  const scope = [...new Set(args.repositories ?? c.scope)].sort()
  insist(['scope', 'activate'].includes(args.action) || !args.repositories, 'unexpected_scope')
  insist(args.action === 'create_incident' || !args.executionId, 'unexpected_execution')
  for (const repo of scope) {
    Repo.parse(repo)
    authorized(s, actor, repo, c.artifact.resourceScope)
  }
  if (args.action === 'activate')
    insist(
      c.state === 'VALIDATED' &&
        c.validation?.passed &&
        c.validation.digest === c.artifact.contentHash,
      'validation_required',
    )
  if (args.action === 'disable' || args.action === 'scope') active(s, args)
  let write: null | {
    repo: string
    fingerprint: string
    buildId: string
    buildVersion: number
    operationId: string
  } = null
  if (args.action === 'create_incident') {
    active(s, args)
    insist(args.executionId, 'execution_required')
    const r = receipt(s, actor, args.executionId)
    insist(
      r.capabilityId === args.capabilityId &&
        r.version === args.version &&
        r.artifactHash === c.artifact.contentHash &&
        r.result.action === 'RECOMMEND_OPEN' &&
        r.buildVersion,
      'recommendation_required',
    )
    verify(s, actor, r.buildId, c.scope, r.buildVersion, c.artifact.objective, r.result)
    const b = s.one('SELECT repo,fingerprint FROM builds WHERE id=?', r.buildId)!
    const fp = normalize(b.fingerprint)
    write = {
      repo: b.repo,
      fingerprint: fp,
      buildId: r.buildId,
      buildVersion: r.buildVersion,
      operationId: hash(['create_incident', b.repo, fp]),
    }
  }
  const details = {
    action: args.action,
    capabilityId: args.capabilityId,
    version: args.version,
    actor,
    hash: c.artifact.contentHash,
    revision: c.revision,
    previousScope: c.scope,
    scope,
    executionId: args.executionId ?? null,
    write,
  }
  const previewId = id('approval'),
    expires = Date.now() + 300000
  s.run(
    'INSERT INTO approvals(id,actor,action,details,expires) VALUES(?,?,?,?,?)',
    previewId,
    actor,
    args.action,
    JSON.stringify(details),
    expires,
  )
  return { previewId, details, expires: new Date(expires).toISOString(), digest: hash(details) }
}
export function terms(s: Store, actor: Actor, previewId: string) {
  operator(actor)
  const a = s.one('SELECT * FROM approvals WHERE id=? AND actor=?', previewId, actor)
  insist(a && a.expires > Date.now(), 'expired_or_unknown_approval', 'DENIED')
  return { a, d: JSON.parse(a.details) as ReturnType<typeof preview>['details'] }
}
// Called by the local operator console after reviewing the exact terms. Never registered as an MCP tool.
export function approveLocally(s: Store, previewId: string, reviewedDigest: string) {
  const { a, d } = terms(s, 'operator', previewId)
  insist(a.consumed === 0 && hash(d) === reviewedDigest, 'approval_mismatch', 'DENIED')
  s.tx(() => {
    insist(
      s.run('UPDATE approvals SET consumed=1 WHERE id=? AND consumed=0', previewId).changes === 1,
      'approval_mismatch',
      'DENIED',
    )
    s.run('INSERT INTO approved_terms VALUES(?,?)', previewId, reviewedDigest)
  })
}
type Fault = 'timeout_after_commit' | 'unreconciled_timeout'
export function commit(s: Store, actor: Actor, previewId: string, action: Change, fault?: Fault) {
  let out: Record<string, unknown>
  try {
    out = s.tx(() => {
      const { a, d } = terms(s, actor, previewId)
      insist(a.action === action, 'action_mismatch', 'DENIED')
      if (a.consumed)
        insist(
          s.one('SELECT digest FROM approved_terms WHERE preview=?', previewId)?.digest === hash(d),
          'approved_terms_changed',
          'DENIED',
        )
      if (a.consumed === 2) {
        const prior = s.one(
          'SELECT result FROM change_receipts WHERE preview=? AND beneficiary=? AND action=?',
          previewId,
          actor,
          action,
        )
        insist(prior, 'missing_change_receipt', 'UNKNOWN')
        const current = capability(s, d)
        insist(current.artifact.contentHash === d.hash, 'artifact_changed', 'DENIED')
        for (const repo of d.scope) authorized(s, actor, repo, current.artifact.resourceScope)
        if (d.write) {
          active(s, d)
          authorized(s, actor, d.write.repo, current.scope)
        }
        return JSON.parse(prior.result) as Record<string, unknown>
      }
      insist(a.consumed === 1, 'explicit_approval_required', 'DENIED')
      const c = capability(s, d)
      insist(
        c.artifact.contentHash === d.hash &&
          c.revision === d.revision &&
          canonical(c.scope) === canonical(d.previousScope),
        'stale_approval',
        'DENIED',
      )
      for (const repo of d.scope) authorized(s, actor, repo, c.artifact.resourceScope)
      let result: Record<string, unknown>
      if (action === 'create_incident') {
        const w = d.write!
        active(s, d)
        authorized(s, actor, w.repo, c.scope)
        const b = s.one('SELECT * FROM builds WHERE id=?', w.buildId)
        insist(
          b &&
            b.version === w.buildVersion &&
            b.repo === w.repo &&
            normalize(b.fingerprint) === w.fingerprint,
          'stale_build',
          'ESCALATED',
        )
        const prior = s.one('SELECT outcome FROM operations WHERE id=?', w.operationId)
        let incident = s.one(
          'SELECT id FROM incidents WHERE repo=? AND fingerprint=?',
          w.repo,
          w.fingerprint,
        )
        if (prior) {
          insist(
            incident?.id === JSON.parse(prior.outcome).incidentId,
            'business_state_ambiguous',
            'UNKNOWN',
          )
        } else {
          insist(!incident, 'incident_state_changed', 'ESCALATED')
          const r = receipt(s, actor, d.executionId!)
          verify(s, actor, w.buildId, c.scope, w.buildVersion, c.artifact.objective, r.result)
          const incidentId = id('I')
          s.run('INSERT INTO incidents VALUES(?,?,?)', incidentId, w.repo, w.fingerprint)
          incident = s.one(
            'SELECT id FROM incidents WHERE repo=? AND fingerprint=?',
            w.repo,
            w.fingerprint,
          )
          insist(incident?.id === incidentId, 'write_postcondition', 'UNKNOWN')
          s.run(
            'INSERT INTO operations VALUES(?,?,?,?)',
            w.operationId,
            actor,
            previewId,
            JSON.stringify({ incidentId }),
          )
        }
        result = {
          status: 'SUCCEEDED',
          operationId: w.operationId,
          incidentId: incident!.id,
          reused: !!prior,
        }
      } else {
        if (action === 'activate')
          insist(
            c.state === 'VALIDATED' && c.validation?.passed && c.validation.digest === d.hash,
            'validation_required',
            'DENIED',
          )
        else active(s, d)
        const state = action === 'activate' ? 'ACTIVE' : action === 'disable' ? 'DISABLED' : c.state
        s.run(
          'UPDATE caps SET state=?,scope=?,revision=revision+1 WHERE id=? AND version=?',
          state,
          JSON.stringify(d.scope),
          d.capabilityId,
          d.version,
        )
        result = { status: 'SUCCEEDED', state, scope: d.scope, revision: c.revision + 1 }
      }
      s.run('UPDATE approvals SET consumed=2 WHERE id=?', previewId)
      s.run(
        'INSERT INTO change_receipts VALUES(?,?,?,?)',
        previewId,
        actor,
        action,
        JSON.stringify(result),
      )
      return result
    })
    if (action === 'create_incident' && fault) throw new LostAcknowledgement()
  } catch (e) {
    if (e instanceof LostAcknowledgement) {
      out = reconcile(s, actor, previewId, fault === 'unreconciled_timeout')
    } else {
      s.run(
        'INSERT INTO change_attempts(preview,actor,action,status,reason,at) VALUES(?,?,?,?,?,?)',
        previewId,
        actor,
        action,
        e instanceof Stop ? e.status : 'FAILED',
        e instanceof Stop ? e.message : 'write_failed',
        now(),
      )
      throw e
    }
  }
  s.run(
    'INSERT INTO change_attempts(preview,actor,action,status,reason,at) VALUES(?,?,?,?,?,?)',
    previewId,
    actor,
    action,
    String(out.status),
    String(out.reason ?? ''),
    now(),
  )
  return out
}

class LostAcknowledgement extends Error {}
export function reconcile(s: Store, actor: Actor, previewId: string, simulateReadOutage = false) {
  operator(actor)
  const row = s.one(
    'SELECT details,consumed FROM approvals WHERE id=? AND actor=? AND action=?',
    previewId,
    actor,
    'create_incident',
  )
  insist(row && row.consumed === 2, 'no_committed_attempt', 'DENIED')
  const d = JSON.parse(row.details) as ReturnType<typeof preview>['details'],
    w = d.write!
  const c = capability(s, d)
  authorized(s, actor, w.repo, c.scope)
  let result: Record<string, unknown>
  try {
    if (simulateReadOutage) throw new Stop('UNKNOWN', 'synthetic_authoritative_read_timeout')
    const op = s.one('SELECT outcome FROM operations WHERE id=?', w.operationId)
    const current = s.one(
      'SELECT id FROM incidents WHERE repo=? AND fingerprint=?',
      w.repo,
      w.fingerprint,
    )
    insist(
      op && current && current.id === JSON.parse(op.outcome).incidentId,
      'business_state_ambiguous',
      'UNKNOWN',
    )
    result = {
      status: 'SUCCEEDED',
      operationId: w.operationId,
      incidentId: current.id,
      reconciled: true,
    }
  } catch {
    result = {
      status: 'UNKNOWN',
      operationId: w.operationId,
      reason: 'outcome_requires_reconciliation',
      executionId: d.executionId,
      version: d.version,
      permittedNextSteps: ['reconcile_authoritative_incident'],
    }
  }
  s.run('UPDATE change_receipts SET result=? WHERE preview=?', JSON.stringify(result), previewId)
  return result
}

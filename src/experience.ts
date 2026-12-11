import type { Capability, Receipt } from './capabilities.ts'

export const procedureName = (objective: string) =>
  objective === 'classify' || objective === 'cap_classify'
    ? 'Identify a build failure'
    : 'Investigate failed software builds'

export function readiness(
  c: Pick<Capability, 'state' | 'validation' | 'scope'>,
  contractsCurrent = true,
) {
  if (!contractsCurrent) return 'Needs new tests'
  if (c.state === 'DISABLED') return 'Permission removed'
  if (c.state === 'ACTIVE') return c.scope.length ? 'Ready to use' : 'No repositories allowed'
  if (c.state === 'VALIDATED') return 'Awaiting approval'
  return c.validation && !c.validation.passed ? 'Testing failed' : 'Awaiting tests'
}
export const words = (value: unknown) => String(value ?? '').replaceAll('_', ' ')
export const elapsed = (ms: number) =>
  ms >= 1000 ? (ms / 1000).toFixed(2) + ' s' : ms.toFixed(1) + ' ms'
export const operation: Record<string, string> = {
  read_build: 'Read the build record',
  lookup_error_signature: 'Identify the failure',
  find_existing_incident: 'Look for an existing incident',
  branch: 'Choose the next step',
  finish: 'Check the conclusion',
  escalate: 'Hand the case back for investigation',
}
const reasons: Record<string, string> = {
  experiment_id_required: 'Resume this experiment in the same conversation or start a new one.',
  choose_original_conversation:
    'Return to the original Myelin conversation to continue the right experiment, or start a fresh one.',
  experiment_unavailable:
    'This experiment belongs to another connection or the connection has expired. Return to the original paired conversation.',
  experiment_cancelled: 'This experiment has ended. Start a new experiment to continue.',
  finish_first_round:
    'Let the agent finish investigating the original build before teaching Myelin.',
  no_scope_to_restore:
    'There is no current access removal to undo. Review the experiment’s latest permissions.',
  scope_challenge_unavailable:
    'This experiment needs active atlas permission before it can demonstrate removing access.',
  experiment_capacity:
    'This connection has reached its experiment limit. Continue an existing experiment.',
  unknown_signature:
    'The failure does not match a known signature. Ask ChatGPT to investigate the evidence.',
  unsupported_input: 'This case falls outside the tested procedure. Ask for an investigation.',
  missing_evidence:
    'The procedure had too little evidence to reach a conclusion. Review the build.',
  build_unavailable: 'This build could not be read. Check the build ID before trying again.',
  invalid_build_id: 'Use a build ID such as B-104.',
  repository_out_of_scope:
    'This build is outside the current permissions. Ask the operator to review access.',
  capability_inactive: 'This version is unavailable for reuse. Review its tests and approval.',
  authorization_revoked: 'Your connection has expired or was revoked. Reconnect Myelin in ChatGPT.',
  scope_or_version_changed:
    'Access changed during the investigation. Review the current permissions.',
  stale_resource_version: 'The build changed during the investigation. Start a fresh run.',
  tool_contract_changed: 'A tool has changed. Generate and test a new version before using it.',
  artifact_hash_mismatch:
    'The saved program differs from its fingerprint. Ask the operator to inspect it.',
  empty_trace: 'The investigation has no recorded reads yet. Read the build before finishing.',
  trace_open: 'Finish the current investigation before creating a procedure.',
  trace_unavailable: 'This investigation is unavailable to the current connection.',
  no_approved_procedure:
    'There is no approved version for this task. Open Myelin to review available procedures.',
  capability_unavailable: 'This procedure is unavailable to the current connection.',
  unknown_capability: 'This version could not be found. Open Myelin and choose a current version.',
  expired_or_unknown_approval:
    'This review has expired. Return to Myelin and request a fresh review.',
  stale_approval: 'Permissions or the version changed. Review the current terms again.',
  validation_required: 'This version needs passing independent tests before it can be approved.',
  explicit_approval_required: 'An operator must approve the exact change on the review page.',
  incomplete_or_changed_trace:
    'The recorded investigation is incomplete or a tool has changed. Investigate the build again.',
  deadline_exceeded:
    'The investigation ran out of time. Check the recorded steps before trying again.',
  outcome_requires_reconciliation:
    'The write could not be confirmed. Reconcile the incident before retrying.',
  incident_postcondition:
    'The current incident does not support the proposed conclusion. Review the latest records.',
  classification_postcondition:
    'The current failure signature does not support the proposed classification. Review the build.',
  cancelled: 'The investigation was cancelled. Review its record before starting again.',
  incomplete_version_selection:
    'Choose a procedure and version together, or give only the build ID.',
  objective_mismatch: 'This version performs a different task. Choose the matching procedure.',
  invalid_workflow_schema:
    'The generated instructions could not be checked. Review the trace and create a new candidate.',
  execution_limit:
    'The proposed program exceeds its execution limits. Review the source investigation.',
  contract_mismatch:
    'The request or response did not meet the tool contract. Check the build ID and the selected version.',
  spending_ceiling:
    'The application spending limit has been reached. Existing approved procedures can still run.',
  billing_stopped: 'New AI requests are paused. Existing approved procedures can still run.',
  api_key_missing:
    'The compiler is unavailable. Ask the operator to check the server-side API configuration.',
  event_parameters_conflict:
    'This retry identifier belongs to another build. Start a separate request for the new build.',
  learning_request_in_progress:
    'This investigation already has a request in progress. Follow its recorded status before starting another.',
  source_integrity_changed:
    'The source record differs from the saved program provenance. Ask the operator to inspect the evidence.',
  demo_execution_capacity:
    'The shared public demo has reached its storage limit. The recorded demonstration remains available.',
}
export const recovery = (reason: string) =>
  reasons[reason] ?? 'Check the execution or investigation record for the last confirmed step.'
export function outcome(r: Pick<Receipt, 'buildId' | 'result' | 'reason'>) {
  const { status, classification, incidentId, action } = r.result
  if (status === 'SUCCEEDED') {
    const cause = words(classification)
    const detail =
      action === 'LINK_INCIDENT'
        ? 'It matches incident ' + incidentId + '.'
        : action === 'RECOMMEND_OPEN'
          ? 'No matching incident was found. Opening one is recommended.'
          : 'The failure classification is confirmed.'
    return {
      label: 'Completed',
      tone: 'ok',
      summary: r.buildId + ' failed because of ' + cause + '. ' + detail,
    }
  }
  const labels = {
    DENIED: 'Access denied',
    ESCALATED: 'Needs investigation',
    UNKNOWN: 'Outcome uncertain',
    CANCELLED: 'Cancelled',
    FAILED: 'Investigation failed',
  }
  return {
    label: labels[status],
    tone: status === 'DENIED' || status === 'FAILED' ? 'bad' : 'warn',
    summary: recovery(r.reason ?? ''),
  }
}
export function observedFinding(op: string, result: Record<string, unknown>, status: string) {
  if (status !== 'SUCCEEDED') return recovery(String(result.reason ?? ''))
  if (op === 'read_build')
    return (
      String(result.buildId) +
      ' in ' +
      String(result.repo) +
      ' reported ' +
      String(result.fingerprint) +
      '.'
    )
  if (op === 'lookup_error_signature')
    return result.known
      ? 'The signature matched ' + words(result.classification) + '.'
      : 'The catalog contained no matching signature.'
  if (op === 'find_existing_incident')
    return result.exists
      ? 'Incident ' + String(result.incidentId) + ' already covered this failure.'
      : 'There was no matching incident.'
  return 'The result is available in the tool record.'
}

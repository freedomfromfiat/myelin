import type { preview } from './approval.ts'
import { procedureName } from './experience.ts'
export const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  )
export function reviewBody(
  d: ReturnType<typeof preview>['details'],
  nonce: string,
  expires: number,
) {
  const access = d.scope.length ? d.scope.map(escapeHtml).join(', ') : 'no repositories'
  const change =
    d.action === 'create_incident'
      ? 'Create one synthetic incident for ' +
        escapeHtml(d.write?.buildId) +
        ' in ' +
        escapeHtml(d.write?.repo) +
        '.'
      : d.action === 'disable'
        ? 'Remove permission for future runs of this version.'
        : (d.action === 'activate'
            ? 'Allow this version to run in '
            : 'Change permitted repositories to ') +
          access +
          '.'
  return (
    '<h2>' +
    escapeHtml(procedureName(d.capabilityId)) +
    ' · v' +
    d.version +
    '</h2><p><strong>' +
    change +
    '</strong></p>' +
    (d.action === 'activate' || d.action === 'scope'
      ? '<p>This procedure reads build records' +
        (d.capabilityId === 'cap_triage'
          ? ' and looks for existing incidents'
          : ' and failure signatures') +
        '. Creating an incident requires a separate review. You can remove permission in Myelin.</p>'
      : '') +
    '<p>Approving as the paired demo operator. Review expires at <time>' +
    escapeHtml(new Date(expires).toISOString()) +
    '</time>.</p>' +
    '<details><summary>Exact authorization terms</summary><pre>' +
    escapeHtml(JSON.stringify(d, null, 2)) +
    '</pre></details>' +
    '<form method="post"><input name="nonce" type="hidden" value="' +
    escapeHtml(nonce) +
    '"><button>Approve and apply change</button></form><p>Close this window to leave the request unapplied.</p>'
  )
}
export const appliedBody = (out: Record<string, unknown>) =>
  '<p>The change was recorded. Return to Myelin to see the current permission.</p><details><summary>Recorded change</summary><pre>' +
  escapeHtml(JSON.stringify(out, null, 2)) +
  '</pre></details>'

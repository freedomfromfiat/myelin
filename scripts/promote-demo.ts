import { writeFileSync } from 'node:fs'
import { Store } from '../src/store.ts'
import { validate, run, capability } from '../src/capabilities.ts'
import { preview, approveLocally, commit } from '../src/approval.ts'
const s = new Store()
for (const capabilityId of ['cap_triage', 'cap_classify']) {
  const k = { capabilityId, version: 1 }
  const c = capability(s, k)
  if (c.state === 'DRAFT') await validate(s, 'operator', k)
  if (capability(s, k).state === 'VALIDATED') {
    // The hackathon demo operator is explicitly authorized to promote passing synthetic candidates.
    const p = preview(s, 'operator', { ...k, action: 'activate' })
    approveLocally(s, p.previewId, p.digest)
    commit(s, 'operator', p.previewId, 'activate')
  }
  const verified = capability(s, k)
  const receipts = []
  for (const build of ['B-104', 'B-105', 'B-103', 'B-106'])
    receipts.push(await run(s, 'reader', k, build, 'initial-' + build))
  writeFileSync(
    'evidence/' + capabilityId + '-v1-validation.json',
    JSON.stringify(
      {
        state: verified.state,
        validation: verified.validation,
        scope: verified.scope,
        approval: 'local synthetic demo operator',
        receipts,
      },
      null,
      2,
    ) + '\n',
  )
  console.log(
    JSON.stringify({
      capabilityId,
      state: verified.state,
      cases: verified.validation?.cases.length,
      passed: verified.validation?.passed,
      receipts: receipts.map((r) => [r.buildId, r.result.status, r.result.action]),
    }),
  )
}

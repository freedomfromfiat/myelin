import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store, insist } from '../src/store.ts'
import { prepare } from './replay.ts'
import { connect } from './client.ts'
const db = join(mkdtempSync(join(tmpdir(), 'myelin-review-')), 'state.sqlite'),
  s = new Store(db),
  k = await prepare(s, 'triage')
const c = await connect({ db })
try {
  const r = await c.call('run_capability', { ...k, buildId: 'B-103', eventId: 'review-proof' })
  const review = await c.call('investigate_exception', { executionId: r.executionId })
  const again = await c.call('investigate_exception', { executionId: r.executionId })
  insist(review.responseId === again.responseId, 'duplicate_review')
  writeFileSync(
    'evidence/exception-review.json',
    JSON.stringify({ receipt: r, review, reusedResponseId: again.responseId }, null, 2) + '\n',
  )
  console.log(
    JSON.stringify({
      status: review.status,
      model: review.model,
      nextStep: review.advice.nextStep,
      cost: review.estimatedUsd,
    }),
  )
} finally {
  await c.close()
  s.db.close()
}

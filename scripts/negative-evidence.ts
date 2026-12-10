import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { Store, hash, now } from '../src/store.ts'
import { importCandidate } from './replay.ts'
import { capability, validate } from '../src/capabilities.ts'
import { preview } from '../src/approval.ts'
import { checkGraph } from '../src/ir.ts'

const s = new Store(':memory:')
try {
  const key = importCandidate(s, 'triage')
  const original = capability(s, key).artifact
  const { contentHash: _, ...body } = structuredClone(original)
  body.version++
  const branch = body.workflow.nodes.find((n) => n.op === 'branch')
  assert.ok(branch)
  ;[branch.yes, branch.no] = [branch.no, branch.yes]
  checkGraph(body.workflow, Object.keys(body.toolContracts))
  const candidate = { ...body, contentHash: hash(body) },
    k = { ...key, version: candidate.version }
  s.run(
    'INSERT INTO caps VALUES(?,?,?,?,?,?,?,1)',
    k.capabilityId,
    k.version,
    JSON.stringify(candidate),
    candidate.contentHash,
    'DRAFT',
    null,
    '["atlas"]',
  )
  const validation = await validate(s, 'operator', k)
  assert.equal(validation.passed, false)
  let rejection: string | null = null
  try {
    preview(s, 'operator', { ...k, action: 'activate' })
  } catch (error) {
    rejection = (error as Error).message
  }
  assert.equal(rejection, 'validation_required')
  const state = capability(s, k).state
  assert.equal(state, 'DRAFT')
  const report = {
    at: now(),
    origin:
      'Deliberate test mutation of the archived generated triage workflow in an isolated database',
    sourceHash: original.contentHash,
    candidateHash: candidate.contentHash,
    changedNode: branch.id,
    fault: 'Swapped known-signature branch destinations',
    structuralChecksPassed: true,
    validation,
    state,
    activationRejection: rejection,
  }
  writeFileSync('evidence/rejected-candidate.json', JSON.stringify(report, null, 2) + '\n')
  console.log(
    JSON.stringify({
      failedCases: validation.cases.filter((c) => !c.passed).length,
      totalCases: validation.cases.length,
      state,
      rejection,
    }),
  )
} finally {
  s.db.close()
}

import { z } from 'zod'
import { Assessment } from './assessment.ts'
import { Workflow } from './ir.ts'
import { BuildId, Objective, Repo } from './tools.ts'
export const KeySchema = z.strictObject({
  capabilityId: z.enum(['cap_triage', 'cap_classify']),
  version: z.number().int().min(1),
})
export const Loose = z.record(z.string(), z.unknown())
export const ArtifactSchema = z.object({
  id: z.string(),
  version: z.number(),
  created: z.string(),
  objective: Objective,
  workflow: Workflow,
  inputContract: Loose,
  outputContract: Loose,
  toolContracts: z.record(z.string(), z.string()),
  requiredPermissions: z.array(z.string()),
  resourceScope: z.array(Repo),
  limits: z.object({ steps: z.number(), deadlineMs: z.number(), retries: z.number() }),
  provenance: z.object({
    traceId: z.string(),
    traceHash: z.string(),
    observationIds: z.array(z.number()),
    model: z.string(),
    responseId: z.string(),
    usageRun: z.string(),
  }),
  contentHash: z.string(),
})
export const ValidationSchema = z.object({
  digest: z.string(),
  at: z.string(),
  ms: z.number(),
  passed: z.boolean(),
  cases: z.array(
    z.object({
      name: z.string(),
      expected: z.array(z.unknown()),
      actual: z.array(z.unknown()),
      passed: z.boolean(),
    }),
  ),
})
export const State = z.enum(['DRAFT', 'VALIDATED', 'ACTIVE', 'DISABLED'])
export const CapabilitySchema = z.object({
  artifact: ArtifactSchema,
  state: State,
  scope: z.array(Repo),
  revision: z.number(),
  validation: ValidationSchema.nullable(),
})
export const ReceiptSchema = z.object({
  executionId: z.string(),
  capabilityId: z.string(),
  version: z.number(),
  artifactHash: z.string().nullable(),
  actor: z.string(),
  buildId: z.string(),
  repo: Repo.nullable(),
  eventId: z.string().nullable(),
  at: z.string(),
  result: Assessment,
  reason: z.string().nullable(),
  steps: z.array(
    z.object({
      node: z.string(),
      op: z.string(),
      ms: z.number(),
      inputs: Loose.optional(),
      outputs: Loose.optional(),
      next: z.string().optional(),
    }),
  ),
  toolCalls: z.number(),
  workerModelCalls: z.number(),
  buildVersion: z.number().nullable(),
  ms: z.number(),
  exception: z
    .object({
      executionId: z.string(),
      version: z.number(),
      reason: z.string(),
      evidence: z.object({ node: z.string().nullable(), buildVersion: z.number().nullable() }),
      permittedNextSteps: z.array(z.string()),
    })
    .nullable(),
})
export const RunArgs = KeySchema.extend({
  buildId: BuildId,
  eventId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,100}$/)
    .optional(),
})

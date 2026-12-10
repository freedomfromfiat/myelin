import { z } from 'zod'
export const Actions = z.enum(['CLASSIFY', 'LINK_INCIDENT', 'RECOMMEND_OPEN'])
export const Status = z.enum(['SUCCEEDED', 'FAILED', 'DENIED', 'UNKNOWN', 'ESCALATED', 'CANCELLED'])
export const Assessment = z.strictObject({
  status: Status,
  action: Actions.nullable(),
  classification: z.string().nullable(),
  incidentId: z.string().nullable(),
})
export type Assessment = z.infer<typeof Assessment>
export const unresolved = (status: Assessment['status']): Assessment => ({
  status,
  action: null,
  classification: null,
  incidentId: null,
})

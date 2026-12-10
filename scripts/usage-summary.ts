import { writeFileSync } from 'node:fs'
import { usageRows } from '../src/ai.ts'
import { now } from '../src/store.ts'

const rows = usageRows()
const summarize = (rows: ReturnType<typeof usageRows>) => ({
  requests: rows.length,
  observed: rows.filter((r) => r.state === 'observed').length,
  rejected: rows.filter((r) => r.state === 'rejected').length,
  uncertainOrReserved: rows.filter((r) => r.cost === null).length,
  estimatedUsd: Number(rows.reduce((sum, r) => sum + (r.cost ?? 0), 0).toFixed(6)),
  outstandingReservationUsd: Number(
    rows.reduce((sum, r) => sum + (r.cost === null ? r.reserve : 0), 0).toFixed(6),
  ),
})
const report = {
  at: now(),
  boundary: 'Application Responses ledger. Codex counters and public-price scenarios are reported separately in evidence/development-budget.json.',
  configuredCeilingUsd: Number(process.env.MYELIN_SESSION_BUDGET_USD ?? 25),
  ...summarize(rows),
  byPurpose: Object.fromEntries(
    [...new Set(rows.map((r) => r.purpose as string))]
      .sort()
      .map((p) => [p, summarize(rows.filter((r) => r.purpose === p))]),
  ),
}
writeFileSync('evidence/usage-summary.json', JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(summarize(rows)))

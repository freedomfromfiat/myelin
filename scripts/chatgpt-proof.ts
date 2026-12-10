import { writeFileSync } from 'node:fs'
import { Store, hash, insist, now } from '../src/store.ts'
import { trace } from '../src/tools.ts'
import { capability } from '../src/capabilities.ts'
import { usageRows } from '../src/ai.ts'
import { connect } from './client.ts'

const traceId = process.argv[2]
insist(/^tr_[a-f0-9-]{36}$/.test(traceId), 'supply_confirmed_chatgpt_trace')
const s = new Store()
const source = trace(s, 'operator', traceId)
insist(source.closed && source.actor === 'operator', 'paired_sealed_trace_required')
const remote = s.all(
  "SELECT at,route,status,rpc,tool,trace FROM connection_checks WHERE route='/operator/mcp' AND trace=? ORDER BY seq",
  traceId,
)
insist(
  remote.some((r) => r.tool === 'complete_trace' && r.status === 200),
  'missing_remote_completion',
)
const c = await connect()
try {
  let candidate = s.one(
    "SELECT id,version FROM caps WHERE json_extract(artifact,'$.provenance.traceId')=? ORDER BY version DESC LIMIT 1",
    traceId,
  )
  if (!candidate && process.argv.includes('--compile')) {
    const artifact = await c.call('compile_capability', { traceId })
    candidate = { id: artifact.id, version: artifact.version }
  }
  insist(candidate, 'compile_requested_trace_first')
  const k = { capabilityId: candidate.id, version: Number(candidate.version) }
  if (capability(s, k).state === 'DRAFT' && process.argv.includes('--compile'))
    await c.call('validate_capability', k)
  const v = capability(s, k)
  insist(v.artifact.provenance.traceHash === hash(source), 'provenance_mismatch')
  if (process.argv.includes('--run')) {
    insist(v.state === 'ACTIVE', 'real_operator_activation_required')
    for (const buildId of ['B-104', 'B-105', 'B-103', 'B-106']) {
      if (
        !s.one(
          'SELECT id FROM executions WHERE actor=? AND cap=? AND version=? AND build=?',
          'operator',
          k.capabilityId,
          k.version,
          buildId,
        )
      ) {
        const r = await c.call('run_capability', { ...k, buildId })
        const stored = await c.call('get_execution_receipt', { executionId: r.executionId })
        insist(stored.result.status === r.result.status, 'receipt_mismatch')
      }
    }
  }
  const connections = s.all(
    "SELECT at,route,status,rpc,tool,trace FROM connection_checks WHERE route IN ('/authorize','/link','/token','/operator/mcp') AND (route!='/operator/mcp' OR status=200) AND (trace IS NULL OR trace=?) ORDER BY seq",
    traceId,
  )
  const receipts = s
    .all(
      'SELECT receipt FROM executions WHERE cap=? AND version=? ORDER BY rowid',
      k.capabilityId,
      k.version,
    )
    .map((row) => JSON.parse(row.receipt))
  const panelStart = connections.find((x) => x.tool === 'open_myelin')?.at
  const panelReceipts = panelStart
    ? s
        .all(
          "SELECT receipt FROM executions WHERE actor='operator' AND event LIKE 'panel-%' AND json_extract(receipt,'$.at')>=? ORDER BY rowid",
          panelStart,
        )
        .map((row) => JSON.parse(row.receipt))
    : []
  const hostPanel = {
    openTool: connections.some((x) => x.tool === 'open_myelin'),
    appOnlyRefresh: connections.some((x) => x.tool === 'inspect_workspace'),
    receipts: panelReceipts,
    changesSincePanelOpened: panelStart
      ? s.all(
          "SELECT t.at,t.action,t.status,json_extract(a.details,'$.version') AS version,json_extract(r.result,'$.state') AS state,json_extract(r.result,'$.scope') AS newScope FROM change_attempts t JOIN approvals a ON a.id=t.preview JOIN change_receipts r ON r.preview=t.preview WHERE t.at>=? AND t.action IN ('activate','scope','disable') ORDER BY t.seq",
          panelStart,
        )
      : [],
  }
  const report = {
    at: now(),
    host: 'User-confirmed private ChatGPT plugin installation and submitted B-101 investigation',
    upstream: 'Synthetic CI',
    connection: 'Paired OAuth over HTTPS',
    source,
    remoteTraceCalls: remote,
    hostRequests: connections,
    hostPanel,
    artifact: v.artifact,
    compilationUsage: usageRows(v.artifact.provenance.usageRun),
    validation: v.validation,
    lifecycle: v.state,
    approvedScope: v.scope,
    receipts,
  }
  writeFileSync('evidence/chatgpt-live.json', JSON.stringify(report, null, 2) + '\n')
  console.log(
    JSON.stringify({
      traceId,
      ...k,
      state: v.state,
      nodes: v.artifact.workflow.nodes.length,
      passed: v.validation?.passed,
      checks: v.validation?.cases.length,
      receipts: receipts.map((r) => [r.buildId, r.result.status]),
    }),
  )
} finally {
  await c.close()
  s.db.close()
}

import { readFileSync, existsSync } from 'node:fs'
import { withTrace } from './trials.ts'
import { trialView } from './guided.ts'
import { usageRows } from './ai.ts'
import type { McpServer } from '@modelcontextprotocol/server'
import {
  OpenAIExtensions,
  type OpenAIUiToolMetadata,
  type OpenAIUiResourceMetadata,
} from '@openai/mcp-extensions/server'
import { z } from 'zod'
import { currentContracts, inspectCapability, receipt } from './capabilities.ts'
import { trace, traceAccess, Repo } from './tools.ts'
import { authorized, hash, insist, Stop, type Actor, type Store } from './store.ts'
import type { ToolRegistrar } from './mcp.ts'
import { KeySchema, CapabilitySchema, ReceiptSchema, Loose } from './contracts.ts'
export const panelUri = 'ui://myelin/investigation-v2'
const legacyUri = 'ui://myelin/capability-review-v1'
export const PanelData = z.object({
  experiment: z
    .object({
      id: z.string(),
      phase: z.string(),
      traceId: z.string(),
      next: z.string(),
      cancelled: z.boolean(),
      selectedRun: ReceiptSchema.nullable(),
      readCount: z.number(),
      traceWallMs: z.number().nullable(),
      pending: z.object({ id: z.string(), expires: z.string(), action: z.string() }).nullable(),
      scale: z
        .array(
          z.object({
            requests: z.number(),
            individual: z.number(),
            myelin: z.number(),
            fullBatch: z.number().nullable(),
          }),
        )
        .nullable(),
    })
    .optional(),
  eventProof: z
    .object({
      at: z.string(),
      eventId: z.string(),
      statuses: z.array(z.number()),
      verified: z.boolean(),
      unsubscribed: z.boolean(),
    })
    .nullable(),
  generation: z
    .object({
      calls: z.number(),
      ms: z.number(),
      input: z.number(),
      output: z.number(),
      estimatedUsd: z.number(),
    })
    .nullable(),
  tracking: z.string().nullable(),
  compatible: z.boolean(),
  approval: z.object({ actor: z.string(), action: z.string(), at: z.string() }).nullable(),
  totals: z
    .object({
      runs: z.number(),
      completed: z.number(),
      escalated: z.number(),
      denied: z.number(),
      workerCalls: z.number(),
    })
    .nullable(),
  operator: z.boolean(),
  reviewOrigin: z.string().nullable(),
  catalog: z.array(z.object({ capabilityId: z.string(), version: z.number(), state: z.string() })),
  selected: CapabilitySchema.nullable(),
  source: z
    .object({
      traceId: z.string(),
      acquisition: z.string(),
      buildId: z.string(),
      closed: z.string().nullable(),
      created: z.string(),
      objective: z.string(),
      jobs: z.array(
        z.object({
          version: z.number().nullable(),
          stage: z.string(),
          started: z.string(),
          finished: z.string().nullable(),
          outcome: z.string().nullable(),
        }),
      ),
      observations: z.array(
        z.object({
          seq: z.number(),
          op: z.string(),
          contract: z.string(),
          schemaVersion: z.number().optional(),
          args: Loose,
          result: Loose,
          dependencies: z.array(z.number()),
          outcome: z.string(),
          at: z.string(),
          durationMs: z.number(),
        }),
      ),
    })
    .nullable(),
  receipts: z.array(ReceiptSchema),
  benchmark: z
    .object({
      caseCount: z.number(),
      at: z.string(),
      arms: Loose,
      lifecycle: Loose,
      artifactHash: z.string(),
    })
    .nullable(),
  repositories: z.array(Repo),
})
// Only archived release evidence is cached. All access, activity and results come from current state.
const archives = new Map<string, any>()
function archive(name: string) {
  if (!archives.has(name)) {
    const file = new URL('../evidence/' + name + '.json', import.meta.url)
    archives.set(name, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)
  }
  return archives.get(name)
}
const watchArgs = z.strictObject({
  selection: KeySchema.optional(),
  traceId: z
    .string()
    .regex(/^tr_[a-f0-9-]{36}$/)
    .optional(),
})
export function panelData(
  s: Store,
  actor: Actor,
  selection?: { capabilityId: string; version: number },
  origin?: string,
  traceId?: string,
) {
  insist(!(traceId && selection), 'conflicting_selection')
  const watched = traceId ? trace(s, actor, traceId) : null
  if (watched) traceAccess(s, actor, watched)
  const catalog = s.all(
    "SELECT id AS capabilityId,version,state FROM caps WHERE ?='operator' OR (state='ACTIVE' AND EXISTS (SELECT 1 FROM json_each(caps.scope) JOIN grants ON grants.repo=json_each.value WHERE actor=? AND enabled=1)) ORDER BY CASE id WHEN ? THEN 0 ELSE 1 END, version DESC",
    actor,
    actor,
    'cap_triage',
  )
  const correlated = watched
    ? s.one(
        "SELECT id AS capabilityId,version FROM caps WHERE json_extract(artifact,'$.provenance.traceId')=? ORDER BY version DESC LIMIT 1",
        traceId!,
      )
    : null
  const k = watched
    ? catalog.find(
        (v) => v.capabilityId === correlated?.capabilityId && v.version === correlated?.version,
      )
    : (selection ?? catalog[0])
  const c = k
    ? inspectCapability(s, actor, { capabilityId: k.capabilityId, version: k.version })
    : null
  let source = null
  if (c || watched) {
    try {
      const t = watched ?? trace(s, actor, c!.artifact.provenance.traceId)
      traceAccess(s, actor, t)
      const b = s.one('SELECT repo FROM builds WHERE id=?', t.buildId)
      if (b && c)
        authorized(s, actor, b.repo, actor === 'operator' ? c.artifact.resourceScope : c.scope)
      if (c)
        insist(hash(t) === c.artifact.provenance.traceHash, 'source_integrity_changed', 'ESCALATED')
      const proof = archive('chatgpt-live')
      const native =
        proof?.source.traceId === t.traceId && proof.artifact.provenance.traceHash === hash(t)
      source = {
        traceId: t.traceId,
        acquisition: native ? 'ChatGPT · authenticated MCP' : 'Recorded MCP investigation',
        buildId: t.buildId,
        objective: t.objective,
        created: t.created,
        closed: t.closed,
        observations: t.observations.map((o) => ({
          ...o,
          result: Object.fromEntries(Object.entries(o.result).filter(([field]) => field !== 'log')),
        })),
        jobs: s
          .all(
            'SELECT version,stage,started,finished,outcome FROM learning_jobs WHERE trace=? AND (? IS NULL OR version=?) ORDER BY rowid DESC LIMIT 12',
            t.traceId,
            watched ? null : (c?.artifact.version ?? null),
            c?.artifact.version ?? null,
          )
          .reverse(),
      }
    } catch (error) {
      if (watched || !(error instanceof Stop && error.status === 'DENIED')) throw error
    }
  }
  const receipts =
    c && actor === 'operator'
      ? s
          .all(
            'SELECT id FROM executions WHERE cap=? AND version=? AND (actor=? OR ?=?) ORDER BY rowid DESC LIMIT 24',
            k!.capabilityId,
            k!.version,
            actor,
            actor,
            'operator',
          )
          .flatMap((x) => {
            try {
              return [receipt(s, actor, x.id)]
            } catch (error) {
              if (error instanceof Stop && error.status === 'DENIED') return []
              throw error
            }
          })
      : []
  let benchmark = null
  for (const name of ['benchmark-20.json', 'benchmark-chatgpt-v2.json']) {
    if (!c) continue
    const b = archive(name.replace('.json', ''))
    if (!b) continue
    if (b.artifactHash !== c.artifact.contentHash) continue
    benchmark = {
      caseCount: b.caseCount,
      at: b.at,
      arms: b.arms,
      lifecycle: b.lifecycle,
      artifactHash: b.artifactHash,
    }
    break
  }
  let eventProof = null
  const proof = archive('event-delivery')
  if (proof) {
    const attempts = proof.receiver.filter((x: { kind: string }) => x.kind === 'delivery')
    if (attempts.length)
      eventProof = {
        at: proof.at,
        eventId: attempts[0].eventId,
        statuses: attempts.map((x: { status: number }) => x.status),
        verified: attempts.every((x: { verified: boolean }) => x.verified),
        unsubscribed: proof.unsubscribed,
      }
  }
  let generation = null
  if (c && source && actor === 'operator') {
    const a = c.artifact
    const saved = archive(a.version === 2 && a.id === 'cap_triage' ? 'chatgpt-live' : a.id + '-v1')
    const rows =
      saved?.artifact.contentHash === a.contentHash
        ? saved.compilationUsage
        : existsSync(process.env.MYELIN_LEDGER || '.myelin/usage.sqlite')
          ? usageRows(a.provenance.usageRun)
          : []
    if (
      rows?.length &&
      rows.every((r: any) => r.state === 'observed' && r.usage && r.purpose === 'compile') &&
      rows.some((r: any) => r.response === a.provenance.responseId)
    ) {
      generation = {
        calls: rows.length,
        ms: rows.reduce((n: number, r: any) => n + r.ms, 0),
        input: rows.reduce((n: number, r: any) => n + r.usage.input_tokens, 0),
        output: rows.reduce((n: number, r: any) => n + r.usage.output_tokens, 0),
        estimatedUsd: rows.reduce((n: number, r: any) => n + r.cost, 0),
      }
    }
  }
  let compatible = true
  if (c)
    try {
      currentContracts(c.artifact)
    } catch (error) {
      if (!(error instanceof Stop)) throw error
      compatible = false
    }
  const approval =
    c && actor === 'operator'
      ? s.one(
          `SELECT a.actor,a.action,t.at FROM approvals a JOIN change_attempts t ON t.preview=a.id
    JOIN approved_terms p ON p.preview=a.id WHERE a.consumed=2 AND t.status='SUCCEEDED' AND a.action IN ('activate','disable','scope')
    AND json_extract(a.details,'$.hash')=? ORDER BY t.seq DESC LIMIT 1`,
          c.artifact.contentHash,
        )
      : null
  const totals =
    c && actor === 'operator'
      ? s.one(
          `SELECT count(*) runs,
    coalesce(sum(json_extract(receipt,'$.result.status')='SUCCEEDED'),0) completed,
    coalesce(sum(json_extract(receipt,'$.result.status')='ESCALATED'),0) escalated,
    coalesce(sum(json_extract(receipt,'$.result.status')='DENIED'),0) denied,
    coalesce(sum(json_extract(receipt,'$.workerModelCalls')),0) workerCalls FROM executions
    WHERE cap=? AND version=? AND (repo IS NULL OR EXISTS(SELECT 1 FROM grants g WHERE g.actor=? AND g.repo=executions.repo AND g.enabled=1))`,
          c.artifact.id,
          c.artifact.version,
          actor,
        )
      : null
  return {
    generation,
    tracking: traceId ?? null,
    compatible,
    approval: approval ?? null,
    totals: totals ?? null,
    eventProof,
    operator: actor === 'operator',
    reviewOrigin: origin ?? null,
    catalog,
    selected: c,
    source,
    receipts,
    benchmark,
    repositories: s
      .all('SELECT repo FROM grants WHERE actor=? AND enabled=1 ORDER BY repo', actor)
      .map((x) => x.repo),
  }
}
export function registerPanel(
  server: McpServer,
  s: Store,
  actor: Actor,
  addTool: ToolRegistrar,
  origin?: string,
  grant = 'local',
) {
  const view = (a: z.infer<typeof watchArgs>) =>
    a.traceId
      ? withTrace(
          s,
          actor,
          grant,
          a.traceId,
          (db, t) =>
            t ? trialView(t, origin) : panelData(db, actor, a.selection, origin, a.traceId),
          true,
        )
      : panelData(s, actor, a.selection, origin)
  new OpenAIExtensions(server)
  const file = new URL('../.myelin/dist/panel.html', import.meta.url)
  if (!existsSync(file)) return
  const previous = new URL('../.myelin/protected/panel-launch.html', import.meta.url)
  for (const uri of [panelUri, legacyUri])
    server.registerResource(
      uri === panelUri ? 'myelin-investigation' : 'myelin-capability-review',
      uri,
      { title: 'Myelin build investigation', mimeType: 'text/html;profile=mcp-app' },
      async () => ({
        contents: [
          {
            uri,
            mimeType: 'text/html;profile=mcp-app',
            text: readFileSync(uri === legacyUri && existsSync(previous) ? previous : file, 'utf8'),
            _meta: {
              'openai/ui': {
                preferredDisplayMode: 'fullscreen',
                availableDisplayModes: ['inline', 'fullscreen'],
              } satisfies OpenAIUiResourceMetadata,
              ui: { csp: { connectDomains: [], resourceDomains: [] } },
              'openai/widgetDescription':
                'Follow a recorded investigation into a tested procedure, review access and run it on a new build.',
            },
          },
        ],
      }),
    )
  const meta = {
    ui: { resourceUri: panelUri },
    'openai/ui': { entrypoints: [{ type: 'thread' }] } satisfies OpenAIUiToolMetadata,
  }
  addTool(
    'open_myelin',
    'Show what Myelin learned, tested and can reuse. Pass a traceId to follow an investigation, or selection to review a particular version.',
    watchArgs,
    PanelData,
    'read',
    view,
    meta,
  )
  addTool(
    'inspect_workspace',
    'Refresh the selected capability and measured evidence in the review panel.',
    watchArgs,
    PanelData,
    'read',
    view,
    { ui: { visibility: ['app'] } },
  )
}

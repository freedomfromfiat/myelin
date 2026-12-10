import { readFileSync, existsSync } from 'node:fs'
import type { McpServer } from '@modelcontextprotocol/server'
import {
  OpenAIExtensions,
  type OpenAIUiToolMetadata,
  type OpenAIUiResourceMetadata,
} from '@openai/mcp-extensions/server'
import { z } from 'zod'
import { inspectCapability, receipt } from './capabilities.ts'
import { trace, Repo } from './tools.ts'
import { authorized, Stop, type Actor, type Store } from './store.ts'
import type { ToolRegistrar } from './mcp.ts'
import { KeySchema, CapabilitySchema, ReceiptSchema, Loose } from './contracts.ts'
export const panelUri = 'ui://myelin/capability-review-v1'
export const PanelData = z.object({
  eventProof: z
    .object({
      at: z.string(),
      eventId: z.string(),
      statuses: z.array(z.number()),
      verified: z.boolean(),
      unsubscribed: z.boolean(),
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
      observations: z.array(Loose),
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
export function panelData(
  s: Store,
  actor: Actor,
  selection?: { capabilityId: string; version: number },
  origin?: string,
) {
  const catalog = s.all(
    "SELECT id AS capabilityId,version,state FROM caps WHERE ?='operator' OR (state='ACTIVE' AND EXISTS (SELECT 1 FROM json_each(caps.scope) JOIN grants ON grants.repo=json_each.value WHERE actor=? AND enabled=1)) ORDER BY CASE id WHEN ? THEN 0 ELSE 1 END, version DESC",
    actor,
    actor,
    'cap_triage',
  )
  const k = selection ?? catalog[0]
  const c = k
    ? inspectCapability(s, actor, { capabilityId: k.capabilityId, version: k.version })
    : null
  let source = null
  if (c) {
    // Only expose source observations when the viewing principal can read their repository.
    try {
      const t = trace(s, actor, c.artifact.provenance.traceId)
      const b = s.one('SELECT repo FROM builds WHERE id=?', t.buildId)
      if (b) {
        authorized(s, actor, b.repo, actor === 'operator' ? c.artifact.resourceScope : c.scope)
        let acquisition = 'Recorded MCP investigation'
        const proofPath = new URL('../evidence/chatgpt-live.json', import.meta.url)
        if (existsSync(proofPath)) {
          const proof = JSON.parse(readFileSync(proofPath, 'utf8'))
          if (
            proof.source.traceId === t.traceId &&
            proof.artifact.provenance.traceHash === c.artifact.provenance.traceHash
          )
            acquisition = 'ChatGPT · authenticated MCP'
        }
        source = {
          acquisition,
          traceId: t.traceId,
          buildId: t.buildId,
          closed: t.closed,
          observations: t.observations,
        }
      }
    } catch (error) {
      if (!(error instanceof Stop && error.status === 'DENIED')) throw error
    }
  }
  const receipts = c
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
          } catch {
            return []
          }
        })
    : []
  let benchmark = null
  for (const name of ['benchmark-20.json', 'benchmark-chatgpt-v2.json']) {
    const file = new URL('../evidence/' + name, import.meta.url)
    if (!c || !existsSync(file)) continue
    const b = JSON.parse(readFileSync(file, 'utf8'))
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
  const proofFile = new URL('../evidence/event-delivery.json', import.meta.url)
  if (existsSync(proofFile)) {
    const proof = JSON.parse(readFileSync(proofFile, 'utf8'))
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
  return {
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
) {
  new OpenAIExtensions(server)
  const file = new URL('../.myelin/dist/panel.html', import.meta.url)
  if (!existsSync(file)) return
  server.registerResource(
    'myelin-capability-review',
    panelUri,
    { title: 'Myelin capability review', mimeType: 'text/html;profile=mcp-app' },
    async () => ({
      contents: [
        {
          uri: panelUri,
          mimeType: 'text/html;profile=mcp-app',
          text: readFileSync(file, 'utf8'),
          _meta: {
            'openai/ui': {
              preferredDisplayMode: 'fullscreen',
              availableDisplayModes: ['fullscreen'],
            } satisfies OpenAIUiResourceMetadata,
            ui: { csp: { connectDomains: [], resourceDomains: [] } },
            'openai/widgetDescription':
              'Interactive generated workflows, execution scope, validation and receipts.',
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
    'Open Myelin capability review beside this conversation. Inspect the actual workflow, trace, validation and execution receipts.',
    z.strictObject({}),
    PanelData,
    'read',
    () => panelData(s, actor, undefined, origin),
    meta,
  )
  addTool(
    'inspect_workspace',
    'Refresh the selected capability and measured evidence in the review panel.',
    z.strictObject({ selection: KeySchema.optional() }),
    PanelData,
    'read',
    (a) => panelData(s, actor, a.selection, origin),
    { ui: { visibility: ['app'] } },
  )
}

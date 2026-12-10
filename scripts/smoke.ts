import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { connect } from './client.ts'
import { panelUri } from '../src/panel.ts'

const url = new URL(process.argv[2] || 'http://127.0.0.1:4317/mcp')
assert.ok(!url.username && !url.password && !url.search && !url.hash)
const c = await connect({ url: url.href })
try {
  const tools = await c.list()
  const { traceId } = await c.call('begin_trace', { objective: 'triage', buildId: 'B-101' })
  const b = await c.call('read_build', { traceId, buildId: 'B-101' })
  const lookup = { traceId, repo: b.repo, fingerprint: b.fingerprint }
  const signature = await c.call('lookup_error_signature', lookup)
  const incident = await c.call('find_existing_incident', lookup)
  await c.call('complete_trace', { traceId })
  assert.equal(signature.classification, 'type_error')
  assert.equal(incident.incidentId, 'I-71')
  const summary = {
    at: new Date().toISOString(),
    transport: 'Streamable HTTP',
    url: url.href,
    server: c.client.getServerVersion(),
    tools: tools.map((t) => t.name),
    traceId,
    signature,
    incident,
  }
  console.log(JSON.stringify(summary, null, 2))
  if (process.argv.includes('--evidence')) {
    assert.equal(url.protocol, 'https:')
    assert.ok(
      !tools.some((t) => t.name === 'create_synthetic_incident' || t.name === 'compile_capability'),
    )
    const source = await c.call('get_execution_trace', { traceId })
    assert.equal(source.observations.length, 3)
    assert.ok(source.observations.every((o: { schemaVersion: number }) => o.schemaVersion === 1))
    const r = await c.call('run_capability', {
      capabilityId: 'cap_triage',
      version: 1,
      buildId: 'B-105',
    })
    const receipt = await c.call('get_execution_receipt', { executionId: r.executionId })
    assert.deepEqual(receipt, r)
    assert.equal(r.result.incidentId, 'I-71')
    const panel = (await c.client.readResource({ uri: panelUri })).contents[0]
    assert.equal(panel.mimeType, 'text/html;profile=mcp-app')
    const pages: Record<string, number> = {}
    for (const path of ['/', '/privacy', '/terms', '/health']) {
      const res = await fetch(new URL(path, url), {
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
      assert.equal(res.status, 200)
      pages[path] = res.status
      await res.body?.cancel()
    }
    const resource = new URL('/operator/mcp', url)
    const protectedResponse = await fetch(resource, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
    assert.equal(protectedResponse.status, 401)
    const challenge = protectedResponse.headers.get('www-authenticate')
    assert.match(challenge || '', /resource_metadata/)
    const metadata = await (
      await fetch(new URL('/.well-known/oauth-protected-resource/operator/mcp', url), {
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
    ).json()
    assert.equal(metadata.resource, resource.href)
    const proof = {
      ...summary,
      source,
      receipt,
      entrypoint: tools.find((t) => t.name === 'open_myelin')?._meta,
      panel: {
        uri: panel.uri,
        mimeType: panel.mimeType,
        bytes: 'text' in panel ? Buffer.byteLength(String(panel.text)) : 0,
      },
      pages,
      protectedEndpoint: { status: protectedResponse.status, challenge, metadata },
      client: 'Official TypeScript MCP client',
      verificationBoundary: 'Official TypeScript MCP client. Separate ChatGPT host evidence is in chatgpt-live.json.',
    }
    writeFileSync('evidence/https-deployment.json', JSON.stringify(proof, null, 2) + '\n')
  }
} finally {
  await c.close()
}

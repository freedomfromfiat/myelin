// A real API model chooses tools from the server's complete model-visible catalog.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import type { FunctionTool, ResponseInput } from 'openai/resources/responses/responses'
import { connect } from './client.ts'
import { startConsole } from './console.ts'
import { Store, id } from '../src/store.ts'
import { ask, models, usageRows } from '../src/ai.ts'
import { prepare } from './replay.ts'
const db = join(mkdtempSync(join(tmpdir(), 'myelin-conversation-')), 'guide.sqlite'),
  s = new Store(db)
await prepare(s, 'triage')
const initial = s.one('SELECT state,scope,digest,revision FROM caps'),
  rootApprovals = s.one('SELECT count(*) n FROM approvals')!.n
const c = await connect({ db }),
  host = await startConsole(db, 0),
  browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({
    viewport: { width: 1000, height: 860 },
    reducedMotion: 'reduce',
  }),
  out = 'evidence/experience'
mkdirSync(out, { recursive: true })
const ledgerTag = id('guided_ux')
let experimentId = '',
  traceId = ''
const transcript: {
  user: string
  assistant: string
  calls: { name: string; action?: string; error: boolean }[]
}[] = []
try {
  const available = (await c.list()).filter(
    (t) => !(t._meta?.ui as { visibility?: string[] })?.visibility?.every((v) => v === 'app'),
  )
  const tools: FunctionTool[] = available.map((t) => ({
    type: 'function',
    name: t.name,
    description: t.description ?? '',
    parameters: t.inputSchema,
    strict: false,
  }))
  await page.goto(host.bootstrapUrl)
  const f = page.frameLocator('#panel')
  const conversation: ResponseInput = []
  async function turn(user: string) {
    const row = {
      user,
      assistant: '',
      calls: [] as { name: string; action?: string; error: boolean }[],
    }
    transcript.push(row)
    conversation.push({ role: 'user', content: user })
    for (let n = 0; n < 9; n++) {
      const r = await ask(
        models.baseline,
        ledgerTag,
        'guided_conversation',
        {
          input: conversation,
          instructions:
            (c.client.getInstructions() ?? '') +
            ' Talk to the user in plain English. Keep machine identifiers in tool calls. Ask before moving to the next round. Limit replies to a few sentences.',
          tools,
          reasoning: { effort: 'low' },
          include: ['reasoning.encrypted_content'],
        },
        750,
      )
      const calls = r.output.filter((x) => x.type === 'function_call')
      conversation.push(
        ...r.output.filter(
          (v) => v.type === 'message' || v.type === 'reasoning' || v.type === 'function_call',
        ),
      )
      if (!calls.length) {
        row.assistant = r.output_text
        break
      }
      for (const v of calls) {
        const args = JSON.parse(v.arguments)
        const result = await c.client.callTool({ name: v.name, arguments: args }, undefined, {
          timeout: 100000,
        })
        row.calls.push({ name: v.name, action: args.action, error: !!result.isError })
        const record = result.structuredContent as Record<string, any> | undefined
        if (v.name === 'myelin_experiment' && record) {
          experimentId = record.experimentId
          traceId = record.traceId
        }
        const output =
          record && v.name === 'open_myelin'
            ? {
                opened: true,
                experiment: record.experiment?.phase,
                sourceTrace: record.source?.traceId,
              }
            : (record ?? result.content)
        conversation.push({
          type: 'function_call_output',
          call_id: v.call_id,
          output: JSON.stringify(output),
        })
      }
    }
    assert.ok(row.assistant, 'model_turn_did_not_finish')
    console.log(
      row.user,
      row.calls.map((v) => v.name + (v.action ? '/' + v.action : '')),
    )
  }
  const first =
    'Show me why Myelin exists. Give me a problem to solve, teach AI how to handle it, and then show me what happens when the same kind of problem comes back.'
  await turn(first)
  assert.ok(experimentId && traceId)
  const info = async () => c.call('myelin_experiment', { action: 'status', experimentId })
  const firstState = await info()
  assert.deepEqual(
    firstState.observed.map((o: any) => o.tool),
    ['read_build', 'lookup_error_signature', 'find_existing_incident'],
  )
  assert.equal(firstState.phase, 'teach')
  await page.goto(host.origin + '/?traceId=' + traceId)
  await f.getByRole('heading', { name: 'Teach Myelin', exact: true }).waitFor()
  await turn('Yes. Teach Myelin to do that again.')
  const tested = await info()
  assert.equal(tested.program.state, 'VALIDATED')
  assert.equal(tested.program.testsPassed, tested.program.testsRun)
  async function approve() {
    const p = await info()
    if (p.pendingApproval) {
      await f.locator('#refresh').click()
      await f.locator('#review').click()
    } else {
      await f.locator('#refresh').click()
      await f.locator('[data-round=approve]').click()
    }
    const review = page.frameLocator('#approval')
    await review.getByRole('button', { name: 'Approve and apply change' }).click()
    await review.getByRole('heading', { name: 'Change recorded' }).waitFor()
    await page.getByRole('button', { name: 'Return to panel' }).click()
  }
  await approve()
  await turn('I approved it. Give Myelin another problem like the first one.')
  assert.equal((await info()).lastRun.status, 'SUCCEEDED')
  await turn('Try something it has never seen.')
  assert.equal((await info()).lastRun.status, 'ESCALATED')
  await turn(
    'Can I stop this experiment from reading the same repository? Show me the permission change.',
  )
  assert.equal((await info()).pendingApproval, true)
  await approve()
  await turn('Now try the same familiar job without that permission.')
  assert.equal((await info()).lastRun.status, 'DENIED')
  await turn('Show me what it would take to restore the original permission.')
  assert.equal((await info()).pendingApproval, true)
  await approve()
  await turn('What if we had to do this a million times?')
  const final = await info()
  assert.deepEqual(final.program.where, ['atlas'])
  assert.equal(final.scale.at(-1).requests, 1000000)
  assert.deepEqual(s.one('SELECT state,scope,digest,revision FROM caps'), initial)
  assert.equal(s.one('SELECT count(*) n FROM approvals')!.n, rootApprovals)
  assert.equal(s.one('SELECT count(*) n FROM executions')!.n, 0)
  await f.locator('#refresh').click()
  await f.getByRole('heading', { name: 'What repetition could cost' }).waitFor()
  await page.screenshot({ path: out + '/guided-session.png' })
  const cost = usageRows(ledgerTag).map((r) => ({
    model: r.model,
    input: r.usage?.input_tokens,
    output: r.usage?.output_tokens,
    estimatedUsd: r.cost,
  }))
  const snapshot = await c.call('open_myelin', { traceId })
  const report = {
    at: new Date().toISOString(),
    surface:
      'OpenAI Responses Sol conversation with the discovered MCP catalog, isolated data, local Chrome MCP Apps reference host. All three permission reviews executed through the operator page.',
    prompt: first,
    transcript,
    firstState,
    tested,
    final,
    source: snapshot.source,
    program: snapshot.selected.artifact,
    receipts: snapshot.receipts,
    tests: snapshot.selected.validation,
    compiler: snapshot.generation,
    modelCalls: cost.length,
    conversationEstimatedUsd: cost.reduce((a, v) => a + v.estimatedUsd, 0),
    modelUsage: cost,
    sharedWorkspaceUnchanged: true,
  }
  writeFileSync(out + '/guided-conversation.json', JSON.stringify(report, null, 2) + '\n')
} catch (e) {
  writeFileSync(
    out + '/guided-attempt.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        transcript,
        reason: e instanceof Error ? e.message.slice(0, 250) : 'unconfirmed',
        modelCalls: usageRows(ledgerTag).length,
      },
      null,
      2,
    ) + '\n',
  )
  throw e
} finally {
  await page.close()
  await browser.close()
  await host.close()
  await c.close()
  s.db.close()
}

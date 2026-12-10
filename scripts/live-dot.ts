import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { Store, now, insist } from '../src/store.ts'
import { grantValid } from '../src/oauth.ts'
import { connect } from './client.ts'
import { trace } from '../src/tools.ts'

const s = new Store()
const subscription = () =>
  s
    .all(
      "SELECT id,grant_id,repo,expires FROM subscriptions WHERE active=1 AND expires>? AND grant_id!='local' AND repo='atlas' ORDER BY verified DESC",
      Date.now(),
    )
    .find((r) => grantValid(s, r.grant_id))
let session = subscription()
if (!session && process.argv.includes('--watch')) {
  console.log('Watching for an authorized Atlas subscription for up to twelve minutes.')
  const until = Date.now() + 12 * 60 * 1000
  while (!session && Date.now() < until) {
    await delay(3000)
    session = subscription()
  }
}
if (!session) {
  console.log('Waiting for a verified paired Atlas subscription.')
  s.db.close()
  process.exit(0)
}
const prior = s.one(
  "SELECT e.body FROM events e JOIN deliveries d ON d.event=e.id JOIN executions x ON x.id=json_extract(e.body,'$.data.executionId') WHERE d.subscription=? AND x.event LIKE 'stage-dot-atlas-%' ORDER BY d.rowid DESC LIMIT 1",
  session.id,
)
let payload = prior ? JSON.parse(prior.body) : null
if (!payload) {
  insist(process.argv.includes('--trigger'), 'run_with_trigger_after_subscribing')
  const cap = s.one(
    "SELECT id,version FROM caps WHERE id='cap_triage' AND state='ACTIVE' AND EXISTS(SELECT 1 FROM json_each(scope) WHERE value='atlas') ORDER BY version DESC LIMIT 1",
  )
  insist(cap, 'active_atlas_capability_required')
  const buildId = ['B-304', 'B-310', 'B-318', 'B-103'].find(
    (b) =>
      !s.one(
        "SELECT id FROM events WHERE cap=? AND version=? AND json_extract(body,'$.data.buildId')=?",
        cap.id,
        cap.version,
        b,
      ),
  )
  insist(buildId, 'fresh_unknown_build_required')
  const c = await connect()
  try {
    const r = await c.call('run_capability', {
      capabilityId: cap.id,
      version: cap.version,
      buildId,
      eventId: 'stage-dot-atlas-' + cap.version + '-' + buildId,
    })
    insist(r.result.status === 'ESCALATED', 'unknown_fixture_must_escalate')
    const e = s.one(
      "SELECT body FROM events WHERE json_extract(body,'$.data.executionId')=?",
      r.executionId,
    )
    insist(e, 'matching_event_required')
    payload = JSON.parse(e.body)
  } finally {
    await c.close()
  }
}
let delivery = s.one(
  'SELECT state,status,attempts FROM deliveries WHERE event=? AND subscription=?',
  payload.eventId,
  session.id,
)
for (let i = 0; delivery && ['pending', 'sending'].includes(delivery.state) && i < 35; i++) {
  await delay(1000)
  delivery = s.one(
    'SELECT state,status,attempts FROM deliveries WHERE event=? AND subscription=?',
    payload.eventId,
    session.id,
  )
}
const followups = s
  .all(
    "SELECT t.id FROM traces t WHERE t.build=? AND t.created>=? AND EXISTS (SELECT 1 FROM connection_checks c WHERE c.route='/operator/mcp' AND c.trace=t.id AND c.tool='read_build') ORDER BY t.created",
    payload.data.buildId,
    payload.timestamp,
  )
  .map((t) => trace(s, 'operator', t.id))
const report = {
  at: now(),
  surface: 'Paired ChatGPT HTTPS subscription',
  subscription: {
    id: session.id,
    repo: session.repo,
    expires: new Date(session.expires).toISOString(),
  },
  event: payload,
  delivery,
  followupTraces: followups,
  dotAuthoredResponse: 'Requires a confirmed Work conversation response',
}
writeFileSync('evidence/live-dot.json', JSON.stringify(report, null, 2) + '\n')
console.log(
  JSON.stringify({
    build: payload.data.buildId,
    event: payload.eventId,
    delivery,
    followups: followups.length,
  }),
)
s.db.close()

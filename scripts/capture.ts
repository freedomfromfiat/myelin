import { connect } from './client.ts'
import { agent } from './agent.ts'
import { models } from '../src/ai.ts'
import { id } from '../src/store.ts'
const c = await connect()
try {
  for (const [build, objective] of [
    ['B-101', 'triage'],
    ['B-102', 'classify'],
  ] as const) {
    const run = id('capture')
    const result = await agent(c, build, objective, models.baseline, run, 'capture')
    console.log(JSON.stringify({ run, objective, ...result }))
  }
} finally {
  await c.close()
}

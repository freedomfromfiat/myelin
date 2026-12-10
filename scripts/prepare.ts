import { Store } from '../src/store.ts'
import { capability, validate } from '../src/capabilities.ts'
import { prepare, importCandidate } from './replay.ts'
const s = new Store()
for (const objective of ['triage', 'classify'] as const) console.log(await prepare(s, objective))

if (process.argv.includes('--chatgpt')) {
  const k = importCandidate(s, 'triage', 2)
  if (capability(s, k).state === 'DRAFT') await validate(s, 'operator', k)
  console.log({ ...k, state: capability(s, k).state })
}

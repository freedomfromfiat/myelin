import { Store } from '../src/store.ts'
import { prepare } from './replay.ts'
const s = new Store()
for (const objective of ['triage', 'classify'] as const) console.log(await prepare(s, objective))

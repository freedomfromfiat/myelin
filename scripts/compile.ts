import { writeFileSync } from 'node:fs'
import { compile } from '../src/compiler.ts'
import { usageRows } from '../src/ai.ts'
import { Store } from '../src/store.ts'
import { trace } from '../src/tools.ts'
const s = new Store()
for (const traceId of process.argv.slice(2)) {
  const a = await compile(s, 'operator', traceId)
  const stem = 'evidence/' + a.id + '-v' + a.version
  writeFileSync(
    stem + '.json',
    JSON.stringify(
      {
        lifecycle: 'DRAFT',
        artifact: a,
        source: trace(s, 'operator', traceId),
        compilationUsage: usageRows(a.provenance.usageRun),
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  )
  console.log(
    JSON.stringify({
      file: stem + '.json',
      id: a.id,
      version: a.version,
      graph: a.workflow.nodes.map((n) => n.op),
      responseId: a.provenance.responseId,
    }),
  )
}

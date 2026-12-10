import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pairing } from '../src/oauth.ts'
import { Store, hash, insist, id } from '../src/store.ts'
import { approveLocally, terms, commit, reconcile, preview, Changes } from '../src/approval.ts'
import { run, validate } from '../src/capabilities.ts'
import { compile } from '../src/compiler.ts'
const s = new Store()
const [action, resource, versionString, ...rest] = process.argv.slice(2)
const k = { capabilityId: resource, version: Number(versionString) }
let result: unknown
switch (action) {
  case 'pairing':
    insist(stdin.isTTY && stdout.isTTY, 'interactive_terminal_required')
    console.log('Single-use code for the Myelin OAuth consent page (expires in five minutes)')
    console.log(pairing(s))
    process.exit(0)
  case 'connection':
    result = s.one("SELECT name FROM sqlite_master WHERE type='table' AND name='connection_checks'")
      ? s.all(
          'SELECT at,route,status,rpc,tool,trace FROM connection_checks ORDER BY seq DESC LIMIT 30',
        )
      : []
    break
  case 'list':
    result = s.all('SELECT id,version,state,scope,digest FROM caps ORDER BY id,version')
    break
  case 'reconcile':
    result = reconcile(s, 'operator', resource)
    break
  case 'traces':
    result = s.all(
      'SELECT id,actor,objective,build,closed FROM traces ORDER BY created DESC LIMIT 15',
    )
    break
  case 'compile':
    result = await compile(s, 'operator', resource)
    break
  case 'validate':
    result = await validate(s, 'operator', k)
    break
  case 'run':
    result = await run(s, 'operator', k, rest[0], rest[1] || id('manual'))
    break
  case 'preview': {
    const change = Changes.parse(rest[0])
    result = preview(s, 'operator', {
      ...k,
      action: change,
      repositories: change === 'scope' ? rest.slice(1) : undefined,
      executionId: change === 'create_incident' ? rest[1] : undefined,
    })
    break
  }
  case 'approve': {
    const { d } = terms(s, 'operator', resource)
    console.log(JSON.stringify(d, null, 2))
    insist(stdin.isTTY && stdout.isTTY, 'interactive_terminal_required')
    const ui = createInterface({ input: stdin, output: stdout })
    try {
      insist(
        (await ui.question('Type CONFIRM to authorize these exact terms: ')) === 'CONFIRM',
        'cancelled',
        'CANCELLED',
      )
    } finally {
      ui.close()
    }
    approveLocally(s, resource, hash(d))
    result = commit(s, 'operator', resource, d.action)
    break
  }
  default:
    throw new Error(
      'Use list, traces, compile TRACE, validate CAP VERSION, run CAP VERSION BUILD [EVENT], preview CAP VERSION ACTION [REPO ... | EXECUTION], or approve PREVIEW.',
    )
}
console.log(JSON.stringify(result, null, 2))

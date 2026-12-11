import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { withReview } from '../src/trials.ts'
import { authTables, pairing } from '../src/oauth.ts'
import { Store, hash, insist, id } from '../src/store.ts'
import { approveLocally, terms, commit, reconcile, preview, Changes } from '../src/approval.ts'
import { run, validate } from '../src/capabilities.ts'
import { compile } from '../src/compiler.ts'
const s = new Store()
const [action, resource, versionString, ...rest] = process.argv.slice(2)
const k = { capabilityId: resource, version: Number(versionString) }
let result: unknown
switch (action) {
  case 'disconnect': {
    insist(stdin.isTTY && stdout.isTTY, 'interactive_terminal_required')
    authTables(s)
    const rows = s.all(
      'SELECT id,expires FROM oauth_grants WHERE active=1 AND expires>? ORDER BY expires DESC',
      Date.now(),
    )
    if (!rows.length) {
      result = { activeConnections: 0 }
      break
    }
    rows.forEach((row, i) =>
      console.log(
        i + 1 + '. Paired demo connection expiring ' + new Date(row.expires).toISOString(),
      ),
    )
    const ui = createInterface({ input: stdin, output: stdout })
    try {
      const i = Number(await ui.question('Connection number to disconnect (Enter to cancel): ')) - 1
      insist(Number.isInteger(i) && rows[i], 'cancelled', 'CANCELLED')
      insist(
        (await ui.question('Type DISCONNECT to stop new requests for this grant: ')) ===
          'DISCONNECT',
        'cancelled',
        'CANCELLED',
      )
      result = {
        disconnected:
          s.run('UPDATE oauth_grants SET active=0 WHERE id=? AND active=1', rows[i].id).changes ===
          1,
      }
    } finally {
      ui.close()
    }
    break
  }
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
      repositories:
        change === 'scope' || (change === 'activate' && rest.length > 1)
          ? rest.slice(1)
          : undefined,
      executionId: change === 'create_incident' ? rest[1] : undefined,
    })
    break
  }
  case 'approve': {
    const { d } = withReview(s, 'local', resource, (db) => terms(db, 'operator', resource))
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
    result = withReview(s, 'local', resource, (db) => {
      approveLocally(db, resource, hash(d))
      return commit(db, 'operator', resource, d.action)
    })
    break
  }
  default:
    throw new Error(
      'Use list, traces, compile TRACE, validate CAP VERSION, run CAP VERSION BUILD [EVENT], preview CAP VERSION ACTION [REPO ... | EXECUTION], or approve PREVIEW.',
    )
}
console.log(JSON.stringify(result, null, 2))

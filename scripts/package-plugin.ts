import { cpSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { insist } from '../src/store.ts'
const url = new URL(process.argv[2] || 'http://127.0.0.1:4317/mcp')
insist(
  url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'),
  'https_or_loopback_required',
)
insist(
  ['/mcp', '/operator/mcp'].includes(url.pathname) &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password,
  'invalid_mcp_endpoint',
)
const work = mkdtempSync(join(tmpdir(), 'myelin-package-'))
cpSync('plugins/myelin', work, { recursive: true })
const read = (file: string) => JSON.parse(readFileSync(join(work, file), 'utf8'))
const write = (file: string, v: unknown) =>
  writeFileSync(join(work, file), JSON.stringify(v, null, 2) + '\n')
const portable = read('mcp.json'),
  compat = read('.mcp.json')
portable.mcpServers.myelin.url = url.href
compat.mcpServers.myelin.url = url.href
if (url.pathname === '/operator/mcp')
  portable.mcpServers.myelin.extensions['com.openai'].auth = {
    type: 'oauth',
    authorizationUrl: url.origin + '/authorize',
    tokenUrl: url.origin + '/token',
    registrationUrl: url.origin + '/register',
    client: { mode: 'dcr' },
    baseScopes: ['myelin:operator'],
  }
write('mcp.json', portable)
write('.mcp.json', compat)
const overlay = read('.codex-plugin/plugin.json')
overlay.interface.websiteURL = url.origin + '/'
overlay.interface.privacyPolicyURL = url.origin + '/privacy'
overlay.interface.termsOfServiceURL = url.origin + '/terms'
write('.codex-plugin/plugin.json', overlay)
const id = process.argv[3]
if (id) {
  insist(/^plugin_asdk_app_[A-Za-z0-9_-]+$/.test(id), 'use_registered_connection_id')
  const manifest = read('.codex-plugin/plugin.json')
  write('.app.json', { apps: { myelin: { id: id.slice('plugin_'.length) } } })
  manifest.apps = './.app.json'
  write('.codex-plugin/plugin.json', manifest)
}
mkdirSync('.myelin/packages', { recursive: true })
const dest = resolve('.myelin/packages/myelin-plugin.zip')
const zipped = execFileSync('zip', ['-q', '-r', '-', '.'], {
  cwd: work,
  maxBuffer: 8 * 1024 * 1024,
})
writeFileSync(dest, zipped)
console.log('Prepared ' + dest + ' for ' + url.origin + url.pathname)

import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'
const state = document.querySelector<HTMLElement>('#status')!
async function request(path: string, body?: unknown) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error('Request failed (' + res.status + ')')
  return res
}
try {
  const trace = new URLSearchParams(location.search).get('traceId')
  const selection = trace && /^tr_[a-f0-9-]{36}$/.test(trace) ? { traceId: trace } : {}
  const nonce = location.hash.slice(1)
  history.replaceState({}, '', location.pathname + location.search)
  if (nonce) await request('/session', { nonce })
  const frame = document.querySelector<HTMLIFrameElement>('#panel')!
  const bridge = new AppBridge(
    null,
    { name: 'Myelin local MCP Apps reference host', version: '0.1.0' },
    { openLinks: {}, serverTools: {}, logging: {} },
    { hostContext: { theme: 'dark', displayMode: 'inline' } },
  )
  bridge.oncalltool = async (p) => (await request('/tool', p)).json()
  bridge.onopenlink = async ({ url }) => {
    const target = new URL(url)
    if (
      target.origin !== location.origin ||
      !/^\/review\/approval_[a-f0-9-]{36}$/.test(target.pathname)
    )
      return { isError: true }
    document.querySelector<HTMLIFrameElement>('#approval')!.src = target.href
    document.querySelector<HTMLDialogElement>('dialog')!.showModal()
    return {}
  }
  bridge.oninitialized = async () => {
    const initial = await (
      await request('/tool', { name: 'open_myelin', arguments: selection })
    ).json()
    await bridge.sendToolInput({ arguments: selection })
    await bridge.sendToolResult(initial)
    state.textContent = 'Connected'
  }
  const transport = new PostMessageTransport(frame.contentWindow!, frame.contentWindow!)
  await bridge.connect(transport)
  frame.srcdoc = await (await request('/resource')).text()
  document.querySelector<HTMLButtonElement>('#close')!.onclick = () => {
    document.querySelector<HTMLDialogElement>('dialog')!.close()
    frame.focus()
  }
} catch (e) {
  state.textContent = e instanceof Error ? e.message : 'Connection failed'
}

import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { Store } from './store.ts'
import { makeServer } from './mcp.ts'
import { httpApp } from './http.ts'
import { diskVault, eventService } from './events.ts'
const store = new Store()
if (process.argv.includes('--stdio')) {
  const actor = process.argv.includes('--reader') ? 'reader' : 'operator'
  const options =
    actor === 'operator'
      ? {
          events: eventService(store, diskVault()),
          grant: 'local',
          origin: process.env.MYELIN_REVIEW_ORIGIN,
        }
      : {}
  serveStdio(() => makeServer(store, actor, options))
} else {
  const { app, events } = httpApp(store)
  const port = Number(process.env.MYELIN_PORT || 4317)
  app.listen(port, '127.0.0.1', () =>
    console.error('Myelin synthetic MCP on http://127.0.0.1:' + port + '/mcp'),
  )
  let working = false
  setInterval(async () => {
    if (working) return
    working = true
    try {
      for (let i = 0; i < 4 && (await events.drain()); i++) {}
    } catch {
      console.error('Webhook delivery deferred')
    } finally {
      working = false
    }
  }, 1000).unref()
}

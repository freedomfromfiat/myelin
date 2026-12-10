import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { fileURLToPath } from 'node:url'
export async function connect(
  options: { url?: string; reader?: boolean; db?: string; reviewOrigin?: string } = {},
) {
  const client = new Client({ name: 'myelin-evidence-client', version: '0.1.0' })
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (x): x is [string, string] =>
        typeof x[1] === 'string' &&
        (['PATH', 'HOME', 'TMPDIR', 'TEMP', 'SystemRoot', 'LANG', 'OPENAI_API_KEY'].includes(
          x[0],
        ) ||
          x[0].startsWith('MYELIN_')),
    ),
  )
  if (options.reader) {
    delete env.OPENAI_API_KEY
    env.MYELIN_STOP_BILLING = '1'
  }
  if (options.db) env.MYELIN_DB = options.db
  if (options.reviewOrigin) env.MYELIN_REVIEW_ORIGIN = options.reviewOrigin
  const transport = options.url
    ? new StreamableHTTPClientTransport(new URL(options.url))
    : new StdioClientTransport({
        command: process.execPath,
        args: [
          fileURLToPath(new URL('../src/boot.ts', import.meta.url)),
          '--stdio',
          ...(options.reader ? ['--reader'] : []),
        ],
        env,
        stderr: 'inherit',
      })
  await client.connect(transport)
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 110000 })
    if (r.isError) {
      const msg = (r.content as { text?: string }[])[0]?.text || 'tool_failed'
      throw new Error(msg)
    }
    return r.structuredContent as Record<string, any>
  }
  return {
    client,
    call,
    list: async () => (await client.listTools()).tools,
    close: () => client.close(),
  }
}

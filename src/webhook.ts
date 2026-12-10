import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { Webhook } from 'standardwebhooks'
import { ProtocolError } from '@modelcontextprotocol/server'
export type Poster = (
  url: string,
  body: string,
  headers: Record<string, string>,
  beforeSend?: () => void,
) => Promise<{ status: number; body: string }>
export const callbackError = (reason: string) =>
  new ProtocolError(-32015, 'CallbackEndpointError', { reason })
export function callbackURL(raw: string): URL {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw callbackError('invalid_url')
  }
  if (
    raw.length > 2048 ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.hash ||
    u.port ||
    !u.hostname.includes('.') ||
    isIP(u.hostname) ||
    u.hostname.includes(':') ||
    u.hostname.endsWith('.') ||
    u.hostname.endsWith('.localhost') ||
    u.hostname.endsWith('.local')
  )
    throw callbackError('invalid_url')
  const allowed = process.env.MYELIN_CALLBACK_HOSTS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (allowed?.length && !allowed.includes(u.hostname)) throw callbackError('host_not_allowed')
  return u
}
export function publicAddress(address: string) {
  if (!ipaddr.isValid(address)) return false
  const a = ipaddr.parse(address)
  if (a.range() !== 'unicast') return false
  if (a.kind() === 'ipv6') {
    const v6 = a as ipaddr.IPv6
    if (
      !v6.match(ipaddr.IPv6.parse('2000::'), 3) ||
      v6.match(ipaddr.IPv6.parse('2001::'), 23) ||
      v6.match(ipaddr.IPv6.parse('3fff::'), 20)
    )
      return false
  }
  return true
}
export const publicPost: Poster = async (raw, body, headers, beforeSend) => {
  const url = callbackURL(raw)
  const until = Date.now() + 8000
  let timer: NodeJS.Timeout
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(callbackError('timeout')), 8000)
    timer.unref()
  })
  const addresses = await Promise.race([
    lookup(url.hostname, { all: true, verbatim: true }),
    timeout,
  ]).finally(() => clearTimeout(timer))
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
    throw callbackError('destination_blocked')
  const ip = addresses.find((a) => a.family === 4) ?? addresses[0]
  beforeSend?.()
  // Connect directly to this vetted address. TLS authenticates the original DNS name.
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: ip.address,
        family: ip.family,
        port: 443,
        servername: url.hostname,
        agent: false,
        method: 'POST',
        path: url.pathname + url.search,
        headers: { ...headers, Host: url.host },
        rejectUnauthorized: true,
        signal: AbortSignal.timeout(Math.max(1, until - Date.now())),
      },
      (res) => {
        const chunks: Buffer[] = []
        let bytes = 0
        res.on('data', (part: Buffer) => {
          bytes += part.length
          if (bytes > 16384) {
            req.destroy(callbackError('oversize_response'))
            return
          }
          chunks.push(part)
        })
        res.on('error', reject)
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }),
        )
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}
export function signedHeaders(
  sub: string,
  secrets: string[],
  messageId: string,
  body: string,
  at = new Date(),
) {
  return {
    'Content-Type': 'application/json',
    'webhook-id': messageId,
    'webhook-timestamp': String(Math.floor(at.getTime() / 1000)),
    'webhook-signature': secrets
      .map((secret) => new Webhook(secret).sign(messageId, at, body))
      .join(' '),
    'X-MCP-Subscription-Id': sub,
  }
}

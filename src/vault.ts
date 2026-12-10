import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
export type Secrets = {
  seal: (plain: string, context: string) => string
  open: (cipher: string, context: string) => string
}
export function vault(key: Buffer): Secrets {
  return {
    seal(plain, context) {
      const iv = randomBytes(12),
        c = createCipheriv('aes-256-gcm', key, iv)
      c.setAAD(Buffer.from(context))
      const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')
    },
    open(raw, context) {
      const data = Buffer.from(raw, 'base64'),
        d = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
      d.setAAD(Buffer.from(context))
      d.setAuthTag(data.subarray(12, 28))
      return Buffer.concat([d.update(data.subarray(28)), d.final()]).toString()
    },
  }
}
export function diskVault() {
  const path = process.env.MYELIN_WEBHOOK_KEY_FILE || '.myelin/webhook.key'
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
  }
  return vault(readFileSync(path))
}

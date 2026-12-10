import { existsSync } from 'node:fs'

for (const path of ['.env', '.myelin/connection.env']) {
  if (existsSync(path)) process.loadEnvFile(path)
}

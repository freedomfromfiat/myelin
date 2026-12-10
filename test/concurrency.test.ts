import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { Store } from '../src/store.ts'
import { run } from '../src/capabilities.ts'
import { approveLocally, preview } from '../src/approval.ts'
import { prepare } from '../scripts/replay.ts'
test('independent SQLite connections race six approved writes to one incident', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'myelin-race-')), 'state.sqlite')
  const s = new Store(path),
    k = await prepare(s, 'triage')
  const workers: Worker[] = []
  try {
    for (let i = 0; i < 6; i++) {
      const r = await run(s, 'operator', k, 'B-104', 'racing-' + i),
        p = preview(s, 'operator', { ...k, action: 'create_incident', executionId: r.executionId })
      approveLocally(s, p.previewId, p.digest)
      const w = new Worker(new URL('./commit-worker.ts', import.meta.url), {
        workerData: { path, previewId: p.previewId },
      })
      await once(w, 'message')
      workers.push(w)
    }
    const results = await Promise.all(
      workers.map(async (w) => {
        const next = once(w, 'message')
        w.postMessage('go')
        return (await next)[0]
      }),
    )
    assert.equal(new Set(results.map((r) => r.incidentId)).size, 1)
    assert.equal(results.filter((r) => !r.reused).length, 1)
    assert.equal(s.one('SELECT count(*) AS n FROM operations')!.n, 1)
    assert.equal(
      s.one('SELECT count(*) AS n FROM change_receipts WHERE action=?', 'create_incident')!.n,
      6,
    )
  } finally {
    await Promise.all(workers.map((w) => w.terminate()))
    s.db.close()
  }
})

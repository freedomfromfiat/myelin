import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorized, hash, id, insist, now, operator, repos, Store, type Actor } from './store.ts'
import { grantValid } from './oauth.ts'
type Trial = { id: string; owner: string; trace: string; created: string; cancelled: number }
const memoryDirs = new WeakMap<Store, string>()
const ownerKey = (grant: string) => hash(['Myelin guided experiment', grant])
export function startTrial(root: Store, actor: Actor, grant: string, request?: string) {
  operator(actor)
  insist(grantValid(root, grant), 'authorization_revoked', 'DENIED')
  authorized(root, actor, 'atlas')
  return root.tx(() => {
    if (request) {
      const existing = root.one<Trial>(
        'SELECT * FROM experiments WHERE owner=? AND request=?',
        ownerKey(grant),
        request,
      )
      if (existing) return existing
    }
    insist(
      Number(root.one('SELECT count(*) n FROM experiments WHERE owner=?', ownerKey(grant))?.n) <
        100,
      'experiment_capacity',
    )
    const key = id('exp')
    root.run(
      'INSERT INTO experiments(id,owner,trace,request,created) VALUES(?,?,?,?,?)',
      key,
      ownerKey(grant),
      id('tr'),
      request ?? null,
      now(),
    )
    return root.one<Trial>('SELECT * FROM experiments WHERE id=?', key)!
  })
}
export function trial(root: Store, actor: Actor, grant: string, key: string) {
  operator(actor)
  const r = root.one<Trial>(
    'SELECT * FROM experiments WHERE id=? AND owner=?',
    key,
    ownerKey(grant),
  )
  insist(r && grantValid(root, grant), 'experiment_unavailable', 'DENIED')
  return r
}
export function openTrial(root: Store, actor: Actor, grant: string, key: string, readOnly = false) {
  const row = trial(root, actor, grant, key)
  let dir = root.filename + '.experiments'
  if (root.filename === ':memory:') {
    if (!memoryDirs.has(root)) memoryDirs.set(root, mkdtempSync(join(tmpdir(), 'myelin-trials-')))
    dir = memoryDirs.get(root)!
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new Store(join(dir, row.id + '.sqlite'))
  const guard = () => {
    const current = trial(root, actor, grant, key)
    insist(readOnly || !current.cancelled, 'experiment_cancelled', 'CANCELLED')
    for (const repo of repos) {
      const enabled =
        root.one('SELECT enabled FROM grants WHERE actor=? AND repo=?', actor, repo)?.enabled === 1
          ? 1
          : 0
      db.run(
        'UPDATE grants SET enabled=? WHERE actor=? AND repo=? AND enabled<>?',
        enabled,
        actor,
        repo,
        enabled,
      )
    }
  }
  try {
    guard()
    db.run(
      'INSERT OR IGNORE INTO traces(id,actor,objective,build,created,closed) VALUES(?,?,?,?,?,NULL)',
      row.trace,
      actor,
      'triage',
      'B-101',
      row.created,
    )
    return { db, row, guard, close: () => db.db.close() }
  } catch (e) {
    db.db.close()
    throw e
  }
}
export type OpenTrial = ReturnType<typeof openTrial>
export function withTrace<T>(
  root: Store,
  actor: Actor,
  grant: string,
  traceId: string,
  work: (db: Store, session?: OpenTrial) => T,
  readOnly = false,
): T {
  const row = root.one('SELECT id FROM experiments WHERE trace=?', traceId)
  if (!row) return work(root)
  const t = openTrial(root, actor, grant, row.id, readOnly)
  try {
    return work(t.db, t)
  } finally {
    t.close()
  }
}
export function withReview<T>(
  root: Store,
  grant: string,
  previewId: string,
  work: (db: Store) => T,
): T {
  const row = root.one('SELECT experiment FROM experiment_reviews WHERE preview=?', previewId)
  if (!row) return work(root)
  const t = openTrial(root, 'operator', grant, row.experiment)
  try {
    return work(t.db)
  } finally {
    t.close()
  }
}

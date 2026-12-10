import { hash, type Store } from './store.ts'
import type { Receipt } from './capabilities.ts'
export function eventTables(s: Store) {
  s.db.exec(`
    CREATE TABLE IF NOT EXISTS subscriptions(id TEXT PRIMARY KEY,actor TEXT,grant_id TEXT,repo TEXT,url TEXT,secret TEXT,old_secret TEXT,rotate_until INTEGER,verified INTEGER,expires INTEGER,active INTEGER);
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,cap TEXT,version INTEGER,repo TEXT,body TEXT);
    CREATE TABLE IF NOT EXISTS deliveries(event TEXT,subscription TEXT,state TEXT,attempts INTEGER,due INTEGER,lease TEXT,status INTEGER,PRIMARY KEY(event,subscription));
  `)
}
export function enqueueException(s: Store, r: Receipt) {
  if (r.actor !== 'operator' || !r.exception || !r.repo || !r.eventId) return
  eventTables(s)
  const eventId =
    'evt_' +
    hash([r.capabilityId, r.version, r.repo, r.buildId, r.buildVersion, r.reason]).slice(0, 32)
  const body = {
    eventId,
    name: 'exception.detected',
    timestamp: r.at,
    data: {
      repo: r.repo,
      buildId: r.buildId,
      executionId: r.executionId,
      capabilityId: r.capabilityId,
      version: r.version,
      reason: r.reason,
    },
    cursor: null,
  }
  const inserted = s.run(
    'INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)',
    eventId,
    r.capabilityId,
    r.version,
    r.repo,
    JSON.stringify(body),
  )
  if (inserted.changes)
    s.run(
      "INSERT INTO deliveries(event,subscription,state,attempts,due) SELECT ?,id,'pending',0,? FROM subscriptions WHERE repo=? AND active=1 AND expires>?",
      eventId,
      Date.now(),
      r.repo,
      Date.now(),
    )
}

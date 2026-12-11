import './config.ts'
import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export const now = () => new Date().toISOString()
export const id = (prefix: string) => prefix + '_' + randomUUID()
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    )
  return JSON.stringify(value)
}
export const hash = (data: unknown) =>
  createHash('sha256').update(canonical(data)).digest('hex')
export class Stop extends Error {
  status: 'FAILED' | 'DENIED' | 'UNKNOWN' | 'ESCALATED' | 'CANCELLED'
  constructor(status: Stop['status'], reason: string) {
    super(reason)
    this.status = status
  }
}
export function insist(
  condition: unknown,
  reason: string,
  status: Stop['status'] = 'FAILED',
): asserts condition {
  if (!condition) throw new Stop(status, reason)
}
export class Store {
  db: DatabaseSync
  readonly filename:string
  private statements = new Map<string, StatementSync>()
  constructor(path = process.env.MYELIN_DB || '.myelin/state.sqlite') {
    this.filename=path===':memory:'?path:resolve(path)
    if (path !== ':memory:')
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS builds(id TEXT PRIMARY KEY,repo TEXT,fingerprint TEXT,log TEXT,version INTEGER);
      CREATE TABLE IF NOT EXISTS signatures(fingerprint TEXT PRIMARY KEY,classification TEXT);
      CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY,repo TEXT,fingerprint TEXT,UNIQUE(repo,fingerprint));
      CREATE TABLE IF NOT EXISTS grants(actor TEXT,repo TEXT,enabled INTEGER,PRIMARY KEY(actor,repo));
      CREATE TABLE IF NOT EXISTS traces(id TEXT PRIMARY KEY,actor TEXT,objective TEXT,build TEXT,created TEXT,closed TEXT);
      CREATE TABLE IF NOT EXISTS observations(seq INTEGER PRIMARY KEY,trace TEXT REFERENCES traces(id),op TEXT,contract TEXT,args TEXT,result TEXT,deps TEXT,outcome TEXT,at TEXT,ms REAL);
      CREATE TABLE IF NOT EXISTS caps(id TEXT,version INTEGER,artifact TEXT,digest TEXT,state TEXT,validation TEXT,scope TEXT,revision INTEGER,PRIMARY KEY(id,version));
      CREATE TABLE IF NOT EXISTS executions(id TEXT PRIMARY KEY,cap TEXT,version INTEGER,actor TEXT,build TEXT,repo TEXT,event TEXT,receipt TEXT,UNIQUE(actor,cap,version,event));
      CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY,actor TEXT,action TEXT,details TEXT,expires INTEGER,consumed INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY,actor TEXT,preview TEXT,outcome TEXT);
      CREATE TABLE IF NOT EXISTS investigations(execution TEXT PRIMARY KEY,run TEXT,state TEXT,report TEXT);
      CREATE TABLE IF NOT EXISTS approved_terms(preview TEXT PRIMARY KEY,digest TEXT);
      CREATE TABLE IF NOT EXISTS change_receipts(preview TEXT PRIMARY KEY,beneficiary TEXT,action TEXT,result TEXT);
      CREATE TABLE IF NOT EXISTS change_attempts(seq INTEGER PRIMARY KEY,preview TEXT,actor TEXT,action TEXT,status TEXT,reason TEXT,at TEXT);
      CREATE TABLE IF NOT EXISTS learning_jobs(id TEXT PRIMARY KEY,trace TEXT REFERENCES traces(id),stage TEXT,started TEXT,finished TEXT,outcome TEXT);
      CREATE INDEX IF NOT EXISTS learning_by_trace ON learning_jobs(trace,started);
      CREATE INDEX IF NOT EXISTS execution_by_version ON executions(cap,version,repo);
      CREATE TABLE IF NOT EXISTS experiments(id TEXT PRIMARY KEY, owner TEXT NOT NULL,trace TEXT UNIQUE NOT NULL,request TEXT,created TEXT NOT NULL,cancelled INTEGER DEFAULT 0,UNIQUE(owner,request));
      CREATE TABLE IF NOT EXISTS experiment_reviews(preview TEXT PRIMARY KEY,experiment TEXT REFERENCES experiments(id));
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT);
    `)
    this.tx(() => {
      if(!this.all('PRAGMA table_info(learning_jobs)').some(row=>row.name==='version'))
        this.db.exec('ALTER TABLE learning_jobs ADD COLUMN version INTEGER')
      const fields = new Set(
        this.all('PRAGMA table_info(observations)').map((row) => row.name),
      )
      if (!fields.has('origin_seq'))
        this.db.exec('ALTER TABLE observations ADD COLUMN origin_seq INTEGER')
      if (!fields.has('schema_version'))
        this.db.exec(
          'ALTER TABLE observations ADD COLUMN schema_version INTEGER',
        )
    })
    if (!this.one('SELECT value FROM meta WHERE key=?', 'fixtureVersion'))
      this.tx(() => {
        if (this.one('SELECT value FROM meta WHERE key=?', 'fixtureVersion'))
          return
        const f = JSON.parse(
          readFileSync(
            new URL('../fixtures/upstream.json', import.meta.url),
            'utf8',
          ),
        )
        for (const [b, r, fp, log] of f.builds)
          this.run('INSERT INTO builds VALUES(?,?,?,?,1)', b, r, fp, log)
        for (const [fp, c] of Object.entries(f.signatures))
          this.run('INSERT INTO signatures VALUES(?,?)', fp, String(c))
        for (const [i, r, fp] of f.incidents)
          this.run('INSERT INTO incidents VALUES(?,?,?)', i, r, fp)
        for (const [actor, repos] of Object.entries({
          operator: ['atlas', 'beacon'],
          demo: ['atlas'],
          reader: ['atlas'],
        })) {
          for (const repo of repos)
            this.run('INSERT INTO grants VALUES(?,?,1)', actor, repo)
        }
        this.run('INSERT INTO meta VALUES(?,?)', 'fixtureVersion', '1')
      })
    if (
      this.one('SELECT value FROM meta WHERE key=?', 'fixtureVersion')
        ?.value === '1'
    )
      this.tx(() => {
        this.run(
          'INSERT OR IGNORE INTO builds VALUES(?,?,?,?,1)',
          'B-108',
          'beacon',
          'PULSE-77',
          'A new runner signal interrupted artifact promotion.',
        )
        this.run('UPDATE meta SET value=? WHERE key=?', '2', 'fixtureVersion')
      })
  }
  private statement(sql: string): StatementSync {
    let stmt = this.statements.get(sql)
    if (!stmt) {
      stmt = this.db.prepare(sql)
      if (this.statements.size >= 128)
        this.statements.delete(this.statements.keys().next().value!)
      this.statements.set(sql, stmt)
    }
    return stmt
  }
  one<T = Record<string, any>>(sql: string, ...args: SQLInputValue[]) {
    return this.statement(sql).get(...args) as T | undefined
  }
  all<T = Record<string, any>>(sql: string, ...args: SQLInputValue[]) {
    return this.statement(sql).all(...args) as T[]
  }
  run(sql: string, ...args: SQLInputValue[]) {
    return this.statement(sql).run(...args)
  }
  tx<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }
}
export type Actor = 'operator' | 'reader' | 'demo'
export const repos = ['atlas', 'beacon'] as const
export function authorized(
  s: Store,
  actor: Actor,
  repo: string,
  scope: readonly string[] = repos,
) {
  insist(
    scope.includes(repo) &&
      s.one('SELECT enabled FROM grants WHERE actor=? AND repo=?', actor, repo)
        ?.enabled === 1,
    'repository_out_of_scope',
    'DENIED',
  )
}
export function operator(actor: Actor) {
  insist(actor === 'operator', 'local_operator_required', 'DENIED')
}

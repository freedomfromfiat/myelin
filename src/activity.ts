import { id, insist, now, type Store } from './store.ts'

// Record observable service work only. A missing finish remains uncertain across a restart.
export async function recording<T>(
  s: Store,
  traceId: string,
  stage: 'compile' | 'test',
  work: () => Promise<T>,
  version?: number,
) {
  const attempt = id('job')
  s.tx(() => {
    const active = s.one(
      'SELECT id FROM learning_jobs WHERE trace=? AND stage=? AND version IS ? AND finished IS NULL AND started>?',
      traceId,
      stage,
      version ?? null,
      new Date(Date.now() - 180000).toISOString(),
    )
    insist(!active, 'learning_request_in_progress')
    s.run(
      'INSERT INTO learning_jobs(id,trace,stage,started,version) VALUES(?,?,?,?,?)',
      attempt,
      traceId,
      stage,
      now(),
      version ?? null,
    )
  })
  try {
    const result = await work()
    const generated =
      stage === 'compile' &&
      result &&
      typeof result === 'object' &&
      'version' in result &&
      typeof result.version === 'number'
        ? result.version
        : version
    s.run(
      'UPDATE learning_jobs SET finished=?,outcome=?,version=? WHERE id=?',
      now(),
      'returned',
      generated ?? null,
      attempt,
    )
    return result
  } catch (error) {
    s.run('UPDATE learning_jobs SET finished=?,outcome=? WHERE id=?', now(), 'failed', attempt)
    throw error
  }
}

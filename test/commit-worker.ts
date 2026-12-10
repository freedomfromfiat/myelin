import { Store } from '../src/store.ts'
import { commit } from '../src/approval.ts'
import { parentPort, workerData } from 'node:worker_threads'
const { path, previewId } = workerData
const s = new Store(path)
parentPort!.postMessage('ready')
parentPort!.once('message', () => {
  try {
    parentPort!.postMessage(commit(s, 'operator', previewId, 'create_incident'))
  } finally {
    s.db.close()
    parentPort!.close()
  }
})

import { AsyncLocalStorage } from 'node:async_hooks'
const dispatches = new AsyncLocalStorage<{ calls: number }>()
export function recordModelDispatch() {
  const meter = dispatches.getStore()
  if (meter) meter.calls++
}
export async function measureModelDispatches<T>(work: () => Promise<T>) {
  const meter = { calls: 0 }
  const value = await dispatches.run(meter, work)
  return { value, calls: meter.calls }
}

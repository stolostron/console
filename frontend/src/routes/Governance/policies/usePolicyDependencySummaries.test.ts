/* Copyright Contributors to the Open Cluster Management project */

import type { SearchInput } from '../../Search/search-sdk/search-sdk'
import {
  getCurrentSearchResults,
  getSearchSnapshotKeys,
  runBatchesWithConcurrency,
  type SearchSnapshot,
} from './usePolicyDependencySummaries'

function createBatchRequests() {
  const started: number[] = []
  const complete = new Map<number, () => void>()
  let active = 0
  let maxActive = 0
  const request = (batch: number) =>
    new Promise<void>((resolve) => {
      started.push(batch)
      active++
      maxActive = Math.max(maxActive, active)
      complete.set(batch, () => {
        active--
        resolve()
      })
    })

  return { started, complete, request, getMaxActive: () => maxActive }
}

test('reuses completed Search results across status-only Policy updates', () => {
  const queries: SearchInput[] = [{ limit: 1 }]
  // A Policy status update rebuilds the plan and query objects, but does not change query identity.
  const queriesAfterStatusUpdate: SearchInput[] = [{ limit: 1 }]
  const previousAvailability = new Set(['east'])
  const availabilityAfterStatusUpdate = new Set(['east'])
  const results = [[{ cluster: 'east', compliant: 'Compliant' }]]
  const snapshot: SearchSnapshot = {
    ...getSearchSnapshotKeys(queries, previousAvailability),
    results,
  }

  expect(
    getCurrentSearchResults(snapshot, getSearchSnapshotKeys(queriesAfterStatusUpdate, availabilityAfterStatusUpdate))
  ).toBe(results)
  expect(
    getCurrentSearchResults(snapshot, getSearchSnapshotKeys([{ limit: 2 }], availabilityAfterStatusUpdate))
  ).toBeUndefined()
  expect(
    getCurrentSearchResults(snapshot, getSearchSnapshotKeys(queriesAfterStatusUpdate, new Set(['east', 'west'])))
  ).toBeUndefined()
})

test('limits concurrent Search batches and starts queued work as requests finish', async () => {
  const batches = Array.from({ length: 9 }, (_, index) => index)
  const requests = createBatchRequests()

  const pending = runBatchesWithConcurrency(batches, () => false, requests.request)

  expect(requests.started).toEqual([0, 1, 2, 3])
  expect(requests.getMaxActive()).toBe(4)

  for (const batch of [0, 1, 2, 3]) requests.complete.get(batch)!()
  await Promise.resolve()
  expect(requests.started).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(requests.getMaxActive()).toBe(4)

  for (const batch of [4, 5, 6, 7]) requests.complete.get(batch)!()
  await Promise.resolve()
  expect(requests.started).toEqual(batches)
  requests.complete.get(8)!()
  await pending
})

test('does not schedule more Search batches after cancellation', async () => {
  const batches = Array.from({ length: 9 }, (_, index) => index)
  const requests = createBatchRequests()
  let cancelled = false

  const pending = runBatchesWithConcurrency(batches, () => cancelled, requests.request)

  expect(requests.started).toEqual([0, 1, 2, 3])
  cancelled = true
  for (const batch of [0, 1, 2, 3]) requests.complete.get(batch)!()
  await pending

  expect(requests.started).toEqual([0, 1, 2, 3])
})

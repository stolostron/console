/* Copyright Contributors to the Open Cluster Management project */

import type { NormalizedDependencyReference } from './policyDependencyEvaluation'
import {
  appendTreeNodeId,
  createConcurrencyLimiter,
  dependencyResourceKey,
  isDependencyCycle,
  mapWithConcurrency,
} from './policyDependencyTree'

describe('appendTreeNodeId', () => {
  it('appends encoded path segments without re-encoding the parent ID', () => {
    let id = 'policy-root'
    for (let index = 0; index < 20; index++) {
      id = appendTreeNodeId(id, 'dependency', index, 'ref:"line')
    }

    expect(id.length).toBeLessThan(700)
    expect(id).toContain('ref%3A%22line')
    expect(appendTreeNodeId('policy-root', 'a/b')).toBe('policy-root/a%2Fb')
  })
})

const reference: NormalizedDependencyReference = {
  id: 'reference-compliant',
  apiVersion: 'policy.open-cluster-management.io/v1',
  kind: 'Policy',
  name: 'team-a.leaf',
  sourcePolicyNamespace: 'team-a',
  required: 'Compliant',
  sources: ['root'],
  lookup: {
    type: 'policy',
    clusterName: 'local-cluster',
    namespace: 'weekly-managed',
    name: 'team-a.leaf',
  },
}

describe('dependencyResourceKey', () => {
  it('deduplicates reads across requirements while keeping cluster and resource identity', () => {
    const differentRequirement = { ...reference, id: 'reference-noncompliant', required: 'NonCompliant' as const }
    const otherCluster = {
      ...reference,
      lookup: { ...reference.lookup, namespace: 'other-cluster' },
    }

    expect(dependencyResourceKey(reference)).toBe(dependencyResourceKey(differentRequirement))
    expect(dependencyResourceKey(reference)).not.toBe(dependencyResourceKey(otherCluster))
  })
})

describe('isDependencyCycle', () => {
  it('detects a repeat on the current path but permits a shared descendant on another path', () => {
    const ancestorKeys = [dependencyResourceKey(reference)]
    const sharedDescendant = { ...reference, id: 'same-resource-different-occurrence' }

    expect(isDependencyCycle(sharedDescendant, ancestorKeys)).toBe(true)
    expect(isDependencyCycle(sharedDescendant, [])).toBe(false)
  })
})

describe('mapWithConcurrency', () => {
  it('limits in-flight work and preserves reference order', async () => {
    let active = 0
    let maximumActive = 0

    const results = await mapWithConcurrency([30, 1, 2, 3, 4, 5], 2, async (delay, index) => {
      active++
      maximumActive = Math.max(maximumActive, active)
      await new Promise((resolve) => setTimeout(resolve, delay))
      active--
      return index
    })

    expect(maximumActive).toBe(2)
    expect(results).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('rejects a non-positive concurrency limit', async () => {
    await expect(mapWithConcurrency([1], 0, async (item) => item)).rejects.toThrow(
      'Concurrency must be a positive integer'
    )
  })
})

describe('createConcurrencyLimiter', () => {
  it('limits requests across independent batches', async () => {
    const limitRequest = createConcurrencyLimiter(2)
    let active = 0
    let maximumActive = 0

    const request = (delay: number) =>
      limitRequest(async () => {
        active++
        maximumActive = Math.max(maximumActive, active)
        await new Promise((resolve) => setTimeout(resolve, delay))
        active--
        return delay
      })

    const results = await Promise.all([request(20), request(5), request(1), request(5)])

    expect(maximumActive).toBe(2)
    expect(results).toEqual([20, 5, 1, 5])
  })

  it('releases the slot when a request rejects', async () => {
    const limitRequest = createConcurrencyLimiter(1)

    await expect(limitRequest(async () => Promise.reject(new Error('read failed')))).rejects.toThrow('read failed')
    await expect(limitRequest(async () => 'read succeeded')).resolves.toBe('read succeeded')
  })

  it('rejects a non-positive concurrency limit', () => {
    expect(() => createConcurrencyLimiter(0)).toThrow('Concurrency must be a positive integer')
  })
})
